import fs from 'node:fs';
import path from 'node:path';
import type { Db } from '../db/connection.ts';
import type { Repositories } from '../repos/types.ts';
import { BACKUPS_TO_KEEP } from '../../shared/constants.ts';
import { localDateOf } from '../../shared/time.ts';

const FILE_RE = /^pipeline-(\d{4}-\d{2}-\d{2})\.db$/;

export interface BackupResult {
  created: boolean;
  file: string;
  removed: string[];
}

/**
 * Copy the live database to backups/pipeline-<local date>.db once per local day,
 * then keep only the newest `keep` copies. Safe to call as often as you like.
 */
export async function runDailyBackup(
  db: Db,
  repos: Repositories,
  backupDir: string,
  now: Date,
  opts: { force?: boolean; keep?: number } = {},
): Promise<BackupResult> {
  fs.mkdirSync(backupDir, { recursive: true });
  const tz = repos.settings.get().timezone;
  const file = path.join(backupDir, `pipeline-${localDateOf(now, tz)}.db`);
  let created = false;
  if (opts.force || !fs.existsSync(file)) {
    const tmp = `${file}.tmp`;
    await db.backup(tmp);
    fs.renameSync(tmp, file);
    repos.meta.set('lastBackupAt', now.toISOString());
    created = true;
  }
  const removed = pruneBackups(backupDir, opts.keep ?? BACKUPS_TO_KEEP);
  return { created, file, removed };
}

export function listBackups(backupDir: string): string[] {
  if (!fs.existsSync(backupDir)) return [];
  return fs
    .readdirSync(backupDir)
    .filter((f) => FILE_RE.test(f))
    .sort();
}

function pruneBackups(backupDir: string, keep: number): string[] {
  const files = listBackups(backupDir);
  const excess = files.slice(0, Math.max(0, files.length - keep));
  for (const f of excess) fs.rmSync(path.join(backupDir, f));
  return excess;
}
