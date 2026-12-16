import { memoryRepos } from './helpers.ts';
import { DEFAULT_SETTINGS } from '../src/shared/settings.ts';
import Database from 'better-sqlite3';
import { SCHEMA_VERSION, migrate } from '../src/server/db/schema.ts';
import { loadDemoData } from '../src/server/services/seed.ts';

describe('database', () => {
  it('migrates to the current schema version', () => {
    const { db } = memoryRepos();
    expect(db.pragma('user_version', { simple: true })).toBe(SCHEMA_VERSION);
  });

  it('migration 2 moves the placeholder Skip Genie renewal to the 14th, but not a real date', () => {
    for (const [before, after] of [
      ['2026-12-16', '2026-12-14'],
      ['2026-11-03', '2026-11-03'],
    ]) {
      const db = new Database(':memory:');
      migrate(db);
      db.pragma('user_version = 1');
      db.prepare("INSERT INTO settings (key, value) VALUES ('app', ?)").run(
        JSON.stringify({ skipGenieRenewalDate: before }),
      );
      migrate(db);
      const v = JSON.parse(
        db.prepare("SELECT value FROM settings WHERE key = 'app'").pluck().get() as string,
      ) as { skipGenieRenewalDate: string };
      expect(v.skipGenieRenewalDate).toBe(after);
    }
  });
});

describe('settings repository', () => {
  it('returns defaults on a fresh database', () => {
    const { repos } = memoryRepos();
    expect(repos.settings.get()).toEqual(DEFAULT_SETTINGS);
  });
  it('saves a partial update and keeps the rest', () => {
    const { repos } = memoryRepos();
    repos.settings.update({ dailyDialMinimum: 15, theme: 'dark' });
    const s = repos.settings.get();
    expect(s.dailyDialMinimum).toBe(15);
    expect(s.theme).toBe('dark');
    expect(s.splitPct).toBe(50);
  });
  it('rejects invalid values', () => {
    const { repos } = memoryRepos();
    expect(() => repos.settings.update({ splitPct: 150 })).toThrow();
    expect(() => repos.settings.update({ timezone: 'Mars/Olympus' })).toThrow();
    expect(repos.settings.get().splitPct).toBe(50);
  });
});

describe('contacts repository', () => {
  it('round-trips a contact with phones and emails', () => {
    const { repos } = memoryRepos();
    const c = repos.contacts.create({
      type: 'expired',
      firstName: 'Test',
      lastName: 'Person',
      tags: ['hot'],
      homestead: false,
      isLLC: true,
      phones: [{ number: '7275550100', source: 'skip_trace' }, { number: '7275550101' }],
      emails: [{ address: 'a@example.com' }],
    });
    const got = repos.contacts.get(c.id);
    expect(got?.stage).toBe('New');
    expect(got?.tags).toEqual(['hot']);
    expect(got?.homestead).toBe(false);
    expect(got?.isLLC).toBe(true);
    expect(got?.phones.map((p) => p.number)).toEqual(['7275550100', '7275550101']);
    expect(got?.emails[0]?.address).toBe('a@example.com');
  });
  it('marks phones on the internal do-not-call list', () => {
    const { repos } = memoryRepos();
    repos.internalDnc.add('7275550100', 'Asked not to be called');
    const c = repos.contacts.create({
      type: 'sphere',
      phones: [{ number: '7275550100' }, { number: '7275550101' }],
    });
    expect(repos.contacts.get(c.id)?.phones.map((p) => p.internalDnc)).toEqual([true, false]);
  });
});

describe('demo data', () => {
  it('loads once and clears completely, leaving real data alone', () => {
    const { repos, now } = memoryRepos();
    const real = repos.contacts.create({ type: 'buyer', firstName: 'Real' });
    repos.activities.add({
      contactId: real.id,
      timestamp: now.toISOString(),
      kind: 'note',
      outcome: null,
      notes: 'keep',
    });

    const { contacts } = loadDemoData(repos, now);
    expect(contacts).toBeGreaterThan(10);
    expect(loadDemoData(repos, now).contacts).toBe(0); // idempotent
    expect(repos.contacts.hasDemo()).toBe(true);
    // Every demo phone is a 555 number.
    for (const c of repos.contacts.listAll().filter((x) => x.isDemo)) {
      for (const p of c.phones) expect(p.number.slice(3, 6)).toBe('555');
    }

    expect(repos.contacts.deleteDemo()).toBe(contacts);
    expect(repos.contacts.listAll().map((c) => c.id)).toEqual([real.id]);
    expect(repos.activities.listAll()).toHaveLength(1);
    expect(repos.tasks.listAll()).toHaveLength(0);
    expect(repos.deals.listAll()).toHaveLength(0);
    expect(repos.skipLedger.listAll()).toHaveLength(0);
  });
});
