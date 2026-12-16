import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildApp } from '../src/server/app.ts';
import { memoryRepos } from './helpers.ts';

function setup() {
  const { db, repos, now } = memoryRepos();
  const backupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-api-'));
  const app = buildApp({ db, repos, dbPath: ':memory:', backupDir, clock: () => now });
  return { app, backupDir };
}

describe('HTTP API', () => {
  it('reads and validates settings', async () => {
    const { app } = setup();
    const ok = await app.inject({
      method: 'PUT',
      url: '/api/settings',
      payload: { dailyDialMinimum: 14 },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().dailyDialMinimum).toBe(14);
    const bad = await app.inject({
      method: 'PUT',
      url: '/api/settings',
      payload: { splitPct: -1 },
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error).toMatch(/splitPct/);
  });

  it('loads and clears demo data, reflected in status', async () => {
    const { app } = setup();
    await app.inject({ method: 'POST', url: '/api/demo/load' });
    expect((await app.inject({ url: '/api/status' })).json().demoLoaded).toBe(true);
    await app.inject({ method: 'DELETE', url: '/api/demo' });
    const st = (await app.inject({ url: '/api/status' })).json();
    expect(st.demoLoaded).toBe(false);
    expect(st.contactCount).toBe(0);
  });

  it('backs up on demand and records the time', async () => {
    const { app, backupDir } = setup();
    const r = await app.inject({ method: 'POST', url: '/api/backup/run' });
    expect(r.json().backups).toHaveLength(1);
    expect(fs.readdirSync(backupDir)).toContain(r.json().file);
    expect((await app.inject({ url: '/api/status' })).json().lastBackupAt).not.toBeNull();
  });

  it('exports JSON as a download', async () => {
    const { app } = setup();
    const r = await app.inject({ url: '/api/export' });
    expect(r.headers['content-disposition']).toMatch(/pipeline-export-2026-12-16\.json/);
    expect(r.json().format).toBe('pipeline-backup');
  });
});
