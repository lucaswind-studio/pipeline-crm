import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { openDb } from '../src/server/db/connection.ts';
import { createSqliteRepositories } from '../src/server/repos/sqlite.ts';
import { listBackups, runDailyBackup } from '../src/server/services/backup.ts';
import { exportAll, importAll } from '../src/server/services/jsonBackup.ts';
import { loadDemoData } from '../src/server/services/seed.ts';
import { memoryRepos } from './helpers.ts';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-test-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('daily backup', () => {
  it('writes one readable copy per local day and keeps the newest 14', async () => {
    const db = openDb(path.join(dir, 'pipeline.db'));
    const repos = createSqliteRepositories(db);
    repos.contacts.create({ type: 'sphere', firstName: 'Backed' });
    const backups = path.join(dir, 'backups');

    const day0 = new Date('2026-12-01T15:00:00Z');
    for (let i = 0; i < 20; i++) {
      await runDailyBackup(db, repos, backups, new Date(day0.getTime() + i * 86_400_000));
    }
    // Same day again: no new file.
    const again = await runDailyBackup(db, repos, backups, new Date('2026-12-20T20:00:00Z'));
    expect(again.created).toBe(false);

    const files = listBackups(backups);
    expect(files).toHaveLength(14);
    expect(files[0]).toBe('pipeline-2026-12-07.db');
    expect(files.at(-1)).toBe('pipeline-2026-12-20.db');
    expect(repos.meta.get('lastBackupAt')).toBe('2026-12-20T15:00:00.000Z');

    const copy = new Database(path.join(backups, files.at(-1) ?? ''), { readonly: true });
    expect(copy.prepare('SELECT firstName FROM contacts').pluck().get()).toBe('Backed');
    copy.close();
    db.close();
  });

  it('names the file by local date, not UTC', async () => {
    const db = openDb(path.join(dir, 'pipeline.db'));
    const repos = createSqliteRepositories(db);
    // 11 PM Eastern, Dec 16 = 04:00 UTC Dec 17
    const r = await runDailyBackup(db, repos, dir, new Date('2026-12-17T04:00:00Z'));
    expect(path.basename(r.file)).toBe('pipeline-2026-12-16.db');
    db.close();
  });
});

describe('JSON export and import', () => {
  it('round-trips every table', () => {
    const a = memoryRepos();
    loadDemoData(a.repos, a.now);
    a.repos.internalDnc.add('7275559999', 'asked');
    a.repos.settings.update({ dailyDialMinimum: 12 });
    const dump = exportAll(a.repos, a.now);

    const b = memoryRepos();
    b.repos.contacts.create({ type: 'buyer', firstName: 'Will be replaced' });
    const summary = importAll(b.repos, JSON.parse(JSON.stringify(dump)));

    expect(summary.contacts).toBe(dump.data.contacts.length);
    const again = exportAll(b.repos, a.now);
    expect(again.data).toEqual(dump.data);
  });

  it('rejects a file that is not a Pipeline backup and leaves data untouched', () => {
    const { repos } = memoryRepos();
    repos.contacts.create({ type: 'buyer' });
    expect(() => importAll(repos, { hello: 'world' })).toThrow(/not a Pipeline backup/);
    expect(repos.contacts.count()).toBe(1);
  });
});
