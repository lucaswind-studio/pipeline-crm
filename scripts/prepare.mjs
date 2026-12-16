// Run by the launch scripts before starting. Installs dependencies and rebuilds the
// front end only when needed (first run, or after pulling new code). No extra deps.
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const at = (...p) => path.join(root, ...p);
const mtime = (p) => (fs.existsSync(p) ? fs.statSync(p).mtimeMs : 0);

function newestIn(dir) {
  let newest = 0;
  if (!fs.existsSync(dir)) return 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    newest = Math.max(newest, e.isDirectory() ? newestIn(p) : fs.statSync(p).mtimeMs);
  }
  return newest;
}

const run = (cmd) => execSync(cmd, { cwd: root, stdio: 'inherit' });

const installed = at('node_modules', '.package-lock.json');
if (!fs.existsSync(installed) || mtime(at('package-lock.json')) > mtime(installed)) {
  console.log('Installing dependencies (first run or after an update)...');
  run('npm install --no-audit --no-fund');
}

const built = at('dist', 'index.html');
const sourceNewest = Math.max(
  newestIn(at('src', 'client')),
  newestIn(at('src', 'shared')),
  mtime(at('vite.config.ts')),
);
if (!fs.existsSync(built) || sourceNewest > mtime(built)) {
  console.log('Building the app...');
  run('npm run build');
}
