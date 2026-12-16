import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  applyOutcome,
  attemptSpacingDays,
  firstClearPhone,
  zonedInstant,
} from '../src/shared/cadence.ts';
import { buildQueue } from '../src/shared/queue.ts';
import { skipCycle, skipStatus } from '../src/shared/skip.ts';
import { makeContact } from '../src/shared/contact.ts';
import { DEFAULT_SETTINGS } from '../src/shared/settings.ts';
import type { Contact } from '../src/shared/types.ts';
import type { Clock } from '../src/shared/compliance.ts';
import { buildApp } from '../src/server/app.ts';
import { memoryRepos } from './helpers.ts';

const tz = 'America/New_York';
const NOW = new Date('2026-12-16T15:00:00Z'); // Wed 10 AM Eastern
const clk: Clock = { now: NOW, timeZone: tz };
const S = DEFAULT_SETTINGS;

function ready(over: Partial<Contact> = {}): Contact {
  return {
    ...makeContact(
      {
        type: 'expired',
        stage: 'Prep',
        firstName: 'Ann',
        ownerOfRecord: 'LEE ANN',
        mlsStatus: 'Expired',
        mlsStatusCheckedAt: '2026-12-16T13:00:00Z',
        phones: [{ number: '7275550100' }, { number: '7275550101' }],
      },
      NOW,
    ),
    ...over,
  };
}

describe('zonedInstant', () => {
  it('converts local 9:00 to UTC in winter and summer', () => {
    expect(zonedInstant('2026-12-18', '09:00', tz)).toBe('2026-12-18T14:00:00.000Z');
    expect(zonedInstant('2027-06-16', '09:00', tz)).toBe('2027-06-16T13:00:00.000Z');
    expect(zonedInstant('2027-03-14', '09:00', tz)).toBe('2027-03-14T13:00:00.000Z'); // DST starts that morning
  });
});

describe('cadence', () => {
  it('spaces 6 attempts over 14 days every 2 days', () => {
    expect(attemptSpacingDays(S)).toBe(2);
    expect(attemptSpacingDays({ cadenceMaxAttempts: 3, cadenceWindowDays: 14 })).toBe(4);
  });
  it('a no-answer moves New/Prep to Attempting and schedules the next try', () => {
    const e = applyOutcome(ready(), { outcome: 'no_answer' }, clk, S);
    expect(e.patch).toMatchObject({
      stage: 'Attempting',
      attemptCount: 1,
      nextFollowUpAt: '2026-12-18T14:00:00.000Z',
    });
    expect(e.activities).toEqual([expect.objectContaining({ kind: 'dial', outcome: 'no_answer' })]);
  });
  it('after the 6th attempt with no conversation: Long-Term Follow-Up in 90 days', () => {
    const e = applyOutcome(
      ready({ stage: 'Attempting', attemptCount: 5 }),
      { outcome: 'voicemail' },
      clk,
      S,
    );
    expect(e.patch).toMatchObject({
      stage: 'Long-Term Follow-Up',
      attemptCount: 6,
      nextFollowUpAt: '2027-03-16T13:00:00.000Z',
    });
  });
  it('but not if you already had a conversation', () => {
    const e = applyOutcome(
      ready({ stage: 'In Conversation', attemptCount: 5 }),
      { outcome: 'no_answer' },
      clk,
      S,
    );
    expect(e.patch.stage).toBeUndefined();
  });
  it('call back later requires a date and uses it', () => {
    expect(() => applyOutcome(ready(), { outcome: 'call_back_later' }, clk, S)).toThrow(/date/);
    const e = applyOutcome(
      ready(),
      { outcome: 'call_back_later', callbackAt: '2026-12-19T20:00:00.000Z' },
      clk,
      S,
    );
    expect(e.patch).toMatchObject({
      stage: 'In Conversation',
      nextFollowUpAt: '2026-12-19T20:00:00.000Z',
    });
  });
  it('relisted elsewhere blocks as represented and follows up in 6 months', () => {
    const e = applyOutcome(ready(), { outcome: 'relisted_elsewhere' }, clk, S);
    expect(e.patch).toMatchObject({
      stage: 'Long-Term Follow-Up',
      mlsStatus: 'Active',
      mlsStatusCheckedAt: NOW.toISOString(),
      nextFollowUpAt: '2027-06-16T13:00:00.000Z',
    });
  });
  it('appointment set celebrates, logs an appointment, and moves the stage', () => {
    const e = applyOutcome(
      ready(),
      { outcome: 'appointment_set', appointmentAt: '2026-12-18T19:00:00.000Z' },
      clk,
      S,
    );
    expect(e.celebrate).toBe(true);
    expect(e.patch).toMatchObject({
      stage: 'Listing Appointment Set',
      nextFollowUpAt: '2026-12-18T19:00:00.000Z',
    });
    expect(e.activities.map((a) => a.kind)).toEqual(['dial', 'appointment_set']);
    const buyer = makeContact({ type: 'buyer', phones: [{ number: '7275550100' }] }, NOW);
    expect(applyOutcome(buyer, { outcome: 'appointment_set' }, clk, S).patch.stage).toBe('Showing');
  });
  it('do not call blocks every number and sets Do Not Contact', () => {
    const e = applyOutcome(ready(), { outcome: 'do_not_call' }, clk, S);
    expect(e.blockNumbers).toEqual(['7275550100', '7275550101']);
    expect(e.patch.stage).toBe('Do Not Contact');
  });
  it('wrong number marks that number so the next call uses another', () => {
    const c = ready();
    const e = applyOutcome(c, { outcome: 'wrong_number', phoneId: c.phones[0]?.id }, clk, S);
    const after = { ...c, phones: (e.patch.phones ?? c.phones) as Contact['phones'] };
    expect(firstClearPhone(after)?.number).toBe('7275550101');
  });
  it('refuses to log a dial to an internal do-not-call number', () => {
    const c = ready();
    const blocked = { ...c, phones: c.phones.map((p) => ({ ...p, internalDnc: true })) };
    expect(() =>
      applyOutcome(blocked, { outcome: 'no_answer', phoneId: c.phones[0]?.id }, clk, S),
    ).toThrow(/do-not-call/);
  });
  it('not interested: expired to Long-Term Follow-Up, buyer to Lost', () => {
    expect(applyOutcome(ready(), { outcome: 'not_interested' }, clk, S).patch.stage).toBe(
      'Long-Term Follow-Up',
    );
    const buyer = makeContact({ type: 'buyer', phones: [{ number: '7275550100' }] }, NOW);
    expect(applyOutcome(buyer, { outcome: 'not_interested' }, clk, S).patch.stage).toBe('Lost');
  });
});

describe('queue ranking', () => {
  const names = (cs: Contact[], mode: 'main' | 'sphere' = 'main') =>
    buildQueue(cs, new Map(), clk, mode).map((i) => `${i.contact.firstName}:${i.bucket}`);

  it('orders overdue, due today, new by most recent expiry, then fewest attempts; hides later days and blocked', () => {
    const cs = [
      ready({ firstName: 'Cadence2', attemptCount: 2, stage: 'Attempting' }),
      ready({ firstName: 'Cadence1', attemptCount: 1, stage: 'Attempting' }),
      ready({ firstName: 'NewOld', statusDate: '2026-12-01' }),
      ready({ firstName: 'NewRecent', statusDate: '2026-12-14' }),
      ready({ firstName: 'Today', attemptCount: 3, nextFollowUpAt: '2026-12-16T20:00:00.000Z' }),
      ready({ firstName: 'Overdue', attemptCount: 3, nextFollowUpAt: '2026-12-14T14:00:00.000Z' }),
      ready({ firstName: 'Later', attemptCount: 1, nextFollowUpAt: '2026-12-18T14:00:00.000Z' }),
      ready({ firstName: 'Stale', mlsStatusCheckedAt: '2026-12-15T13:00:00Z' }),
      ready({ firstName: 'DNC', stage: 'Do Not Contact' }),
      ready({ firstName: 'Off', offLimitsReason: 'Family' }),
    ];
    expect(names(cs)).toEqual([
      'Overdue:overdue',
      'Today:due_today',
      'NewRecent:new',
      'NewOld:new',
      'Cadence1:cadence',
      'Cadence2:cadence',
    ]);
  });

  it('buyers appear only when a follow-up is due; sphere mode lists sphere contacts past cadence', () => {
    const buyer = makeContact(
      { type: 'buyer', firstName: 'Buyer', phones: [{ number: '7275550200' }] },
      NOW,
    );
    const dueBuyer = {
      ...buyer,
      id: 'b2',
      firstName: 'DueBuyer',
      nextFollowUpAt: '2026-12-16T14:00:00.000Z',
    };
    expect(names([buyer, dueBuyer])).toEqual(['DueBuyer:due_today']);

    const sphere = (first: string, last: string | null, cadence: number) => ({
      ...makeContact(
        {
          type: 'sphere',
          firstName: first,
          desiredTouchCadenceDays: cadence,
          phones: [{ number: '7275550300' }],
        },
        NOW,
      ),
      lastContactedAt: last,
    });
    const cs = [
      sphere('Recent', '2026-12-10T15:00:00Z', 30),
      sphere('Overdue60', '2026-09-01T15:00:00Z', 60),
      sphere('Never', null, 30),
      sphere('Due30', '2026-11-16T15:00:00Z', 30),
    ];
    expect(names(cs, 'sphere')).toEqual(['Never:sphere', 'Overdue60:sphere', 'Due30:sphere']);
    expect(names(cs, 'main')).toEqual([]);
  });
});

describe('Skip Genie cycle', () => {
  it('starts on the renewal day, not the 1st', () => {
    expect(skipCycle('2026-11-18', '2026-12-16')).toEqual({
      start: '2026-11-18',
      end: '2026-12-17',
    });
    expect(skipCycle('2026-11-18', '2026-12-18')).toEqual({
      start: '2026-12-18',
      end: '2027-01-17',
    });
    expect(skipCycle('2026-11-18', '2027-01-05')).toEqual({
      start: '2026-12-18',
      end: '2027-01-17',
    });
  });
  it('clamps a 31st renewal to short months', () => {
    expect(skipCycle('2026-01-31', '2027-02-28')).toEqual({
      start: '2027-02-28',
      end: '2027-03-30',
    });
    expect(skipCycle('2026-01-31', '2027-03-15')).toEqual({
      start: '2027-02-28',
      end: '2027-03-30',
    });
    expect(skipCycle('2026-01-31', '2027-03-31')).toEqual({
      start: '2027-03-31',
      end: '2027-04-29',
    });
  });
  it('counts only this cycle and warns at 90 used', () => {
    const s = { skipGenieAllowance: 100, skipGenieRenewalDate: '2026-11-18' };
    const old = Array.from({ length: 50 }, () => ({ date: '2026-11-17' }));
    const cur = Array.from({ length: 89 }, () => ({ date: '2026-12-01' }));
    const st = skipStatus([...old, ...cur, { date: '2026-12-16' }], s, '2026-12-16');
    expect(st).toMatchObject({ used: 90, remaining: 10, usedToday: 1, warn: true });
    expect(skipStatus(cur, s, '2026-12-16').warn).toBe(false);
  });
});

describe('calling API', () => {
  it('logs an outcome, advances the queue, and blocks numbers on do-not-call', async () => {
    const { db, repos, now } = memoryRepos(NOW);
    const app = buildApp({
      db,
      repos,
      dbPath: ':memory:',
      backupDir: fs.mkdtempSync(path.join(os.tmpdir(), 'pq-')),
      clock: () => now,
    });
    const base = {
      type: 'expired' as const,
      stage: 'Prep' as const,
      ownerOfRecord: 'X',
      mlsStatus: 'Expired' as const,
      mlsStatusCheckedAt: NOW.toISOString(),
    };
    const a = repos.contacts.create({
      ...base,
      firstName: 'A',
      statusDate: '2026-12-15',
      phones: [{ number: '7275550100' }],
    });
    const b = repos.contacts.create({
      ...base,
      firstName: 'B',
      statusDate: '2026-12-10',
      phones: [{ number: '7275550200' }],
    });

    const q1 = (await app.inject({ url: '/api/queue' })).json();
    expect(q1.items.map((i: { contact: Contact }) => i.contact.firstName)).toEqual(['A', 'B']);

    const r = (
      await app.inject({
        method: 'POST',
        url: `/api/contacts/${a.id}/outcome`,
        payload: { outcome: 'voicemail', note: 'left vm' },
      })
    ).json();
    expect(r.contact.attemptCount).toBe(1);
    const q2 = (await app.inject({ url: '/api/queue' })).json();
    expect(q2.items.map((i: { contact: Contact }) => i.contact.firstName)).toEqual(['B']);

    const dnc = (
      await app.inject({
        method: 'POST',
        url: `/api/contacts/${b.id}/outcome`,
        payload: { outcome: 'do_not_call' },
      })
    ).json();
    expect(dnc.blocked).toEqual(['7275550200']);
    expect(repos.internalDnc.has('7275550200')).toBe(true);
    expect((await app.inject({ url: '/api/queue' })).json().items).toEqual([]);

    const bad = await app.inject({
      method: 'POST',
      url: `/api/contacts/${a.id}/outcome`,
      payload: { outcome: 'call_back_later' },
    });
    expect(bad.statusCode).toBe(400);
  });

  it('reports the Skip Genie ledger for the current cycle and accepts manual entries', async () => {
    const { db, repos, now } = memoryRepos(NOW);
    repos.settings.update({ skipGenieRenewalDate: '2026-11-18' });
    const app = buildApp({
      db,
      repos,
      dbPath: ':memory:',
      backupDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ps-')),
      clock: () => now,
    });
    await app.inject({
      method: 'POST',
      url: '/api/skip',
      payload: { date: '2026-11-17', searchType: 'name' },
    });
    await app.inject({
      method: 'POST',
      url: '/api/skip',
      payload: { searchType: 'address', note: 'outside the app' },
    });
    const s = (await app.inject({ url: '/api/skip' })).json();
    expect(s).toMatchObject({
      used: 1,
      remaining: 99,
      usedToday: 1,
      cycle: { start: '2026-11-18', end: '2026-12-17' },
    });
    expect(s.entries).toHaveLength(1);
    expect(s.pacing[0]).toEqual({ label: 'Today', credits: 20 });
  });
});
