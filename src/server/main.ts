import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { openDb } from './db/connection.ts';
import { createSqliteRepositories } from './repos/sqlite.ts';
import { buildApp } from './app.ts';
import { runDailyBackup } from './services/backup.ts';
import { DEFAULT_PORT, HOST } from '../shared/constants.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dataDir = path.join(root, 'data');
const dbPath = path.join(dataDir, 'pipeline.db');
const backupDir = path.join(dataDir, 'backups');
const port = Number(process.env.PIPELINE_PORT ?? DEFAULT_PORT);

const db = openDb(dbPath);
const repos = createSqliteRepositories(db);
const app = buildApp({ db, repos, dbPath, backupDir, staticDir: path.join(root, 'dist') });

async function backupTick(): Promise<void> {
  try {
    const r = await runDailyBackup(db, repos, backupDir, new Date());
    if (r.created) console.log(`Backup saved: ${path.basename(r.file)}`);
  } catch (err) {
    console.error('Backup failed:', err);
  }
}

const url = `http://${HOST}:${port}`;

function openBrowser(): void {
  if (process.env.PIPELINE_OPEN_BROWSER !== '1') return;
  const [cmd, args] =
    process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '', url]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).unref();
}

try {
  // Bind to loopback only: nothing outside this computer can reach the app.
  await app.listen({ host: HOST, port });
} catch (err) {
  if ((err as NodeJS.ErrnoException).code === 'EADDRINUSE') {
    console.log(`Pipeline already seems to be running. Opening ${url}`);
    openBrowser();
    db.close();
    process.exit(0);
  }
  throw err;
}
await backupTick();
// Check hourly so a computer left on overnight still gets the next day's copy.
const timer = setInterval(() => void backupTick(), 60 * 60 * 1000);
console.log(`Pipeline is running at ${url}`);
console.log('Keep this window open while you use Pipeline. Close it to stop the app.');
openBrowser();

function shutdown(): void {
  clearInterval(timer);
  void app.close().then(() => {
    db.close();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
