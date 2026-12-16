// What the desktop shortcut runs. Gets the latest code (if online), installs and rebuilds
// only when needed, replaces a running Pipeline that is on older code, then starts the
// server and opens the app window. Node reads this whole file before running it, so a
// `git pull` that changes it mid-run is safe (a .bat file would not be).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PIPELINE_PORT ?? 5317);
const win = process.platform === 'win32';
process.title = 'Pipeline';

function fail(message) {
  console.error(`\n${message}`);
  if (win) {
    // The shortcut keeps this window minimized; make sure a failure is seen.
    spawnSync(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        `Add-Type -AssemblyName PresentationFramework; [System.Windows.MessageBox]::Show('${`${message} Open the minimized Pipeline window in the taskbar for details.`.replace(/'/g, "''")}', 'Pipeline')`,
      ],
      { stdio: 'ignore' },
    );
  }
  process.exit(1);
}

function headCommit() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: root,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim();
  } catch {
    return null;
  }
}

// 1. Latest code. Fast-forward only, never prompts, gives up after 30 s; offline just skips.
if (process.env.PIPELINE_UPDATE !== '0' && fs.existsSync(path.join(root, '.git'))) {
  const before = headCommit();
  console.log('Checking for updates...');
  const r = spawnSync('git', ['pull', '--ff-only', '--quiet'], {
    cwd: root,
    stdio: 'inherit',
    timeout: 30_000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  });
  if (r.status !== 0) {
    console.log("Couldn't check for updates (offline?). Starting the version you have.");
  } else if (headCommit() !== before) {
    console.log('Updated to the latest version.');
  }
}

// 2. Install and build if needed (a fresh process, so it runs the just-pulled version).
const prep = spawnSync(process.execPath, [path.join(root, 'scripts', 'prepare.mjs')], {
  cwd: root,
  stdio: 'inherit',
});
if (prep.status !== 0) fail('Pipeline could not install or build.');

// 3. A Pipeline already running? Reuse it if it's on this code; replace it if it's older.
async function running() {
  try {
    const res = await fetch(`http://127.0.0.1:${PORT}/api/health`, {
      signal: AbortSignal.timeout(1500),
    });
    const body = await res.json();
    // Versions before the shortcut answered just { ok: true }: still Pipeline, just older.
    return body && body.ok === true ? body : null;
  } catch {
    return null;
  }
}

function stopListener() {
  try {
    if (win) {
      execFileSync('powershell', [
        '-NoProfile',
        '-Command',
        `Get-NetTCPConnection -LocalPort ${PORT} -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }`,
      ]);
    } else {
      execFileSync('sh', ['-c', `lsof -ti tcp:${PORT} -sTCP:LISTEN | xargs kill`]);
    }
  } catch {
    // Nothing to stop, or not allowed: the server start below reports a busy port.
  }
}

const current = await running();
if (current && (current.build ?? null) !== headCommit()) {
  console.log('Closing the older Pipeline that is still running...');
  stopListener();
  for (let i = 0; i < 20 && (await running()); i++) await new Promise((r) => setTimeout(r, 250));
}

// 4. Start (or, if the same version is already running, just open its window).
const child = spawn(win ? 'npm.cmd' : 'npm', ['start'], {
  cwd: root,
  stdio: 'inherit',
  shell: win,
  env: { ...process.env, PIPELINE_OPEN_BROWSER: '1' },
});
child.on('exit', (code) => {
  if (code && code !== 0) fail('Pipeline stopped with an error.');
  process.exit(code ?? 0);
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
