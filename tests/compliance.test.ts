import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  canCall,
  canText,
  mlsVerifiedToday,
  prepChecklist,
  queueEligibility,
  sixMonthsFrom,
  skipTraceWindowOpen,
  type Clock,
} from '../src/shared/compliance.ts';
import { makeContact, type ContactInput } from '../src/shared/contact.ts';
import { MLS_STATUSES, type Contact, type MlsStatus } from '../src/shared/types.ts';
import { buildApp } from '../src/server/app.ts';
import { memoryRepos } from './helpers.ts';

const tz = 'America/New_York';
// Wed Dec 16 2026, 10:00 AM Eastern
const NOW = new Date('2026-12-16T15:00:00Z');
const clk: Clock = { now: NOW, timeZone: tz };

/** An expired contact that passes every gate. */
function ready(over: ContactInput | Partial<Contact> = {}): Contact {
  const base = makeContact(
    {
      type: 'expired',
      stage: 'Prep',
      firstName: 'Ann',
      ownerOfRecord: 'LEE ANN',
      mlsStatus: 'Expired',
      mlsStatusCheckedAt: '2026-12-16T13:00:00Z', // 8 AM Eastern today
      phones: [{ number: '7275550100' }],
    },
    NOW,
  );
  return { ...base, ...(over as Partial<Contact>) };
}

const codes = (c: Contact, k = clk) => queueEligibility(c, k).reasons.map((r) => r.code);

describe('MLS status gate, every status', () => {
  const expected: Record<MlsStatus, string[]> = {
    Expired: [],
    Canceled: [],
    Active: ['represented'],
    Pending: ['represented'],
    'Temporarily Off-Market': ['represented'],
    'Withdrawn Conditional': ['represented'],
    Sold: ['sold'],
    Unknown: ['mls_not_verified'],
  };
  it.each(MLS_STATUSES)('%s checked today', (status) => {
    expect(codes(ready({ mlsStatus: status }))).toEqual(expected[status]);
  });
  it('represented statuses say "Represented — do not solicit"', () => {
    const r = queueEligibility(ready({ mlsStatus: 'Pending' }), clk).reasons[0];
    expect(r?.label).toBe('Pending: Represented — do not solicit');
    expect(prepChecklist(ready({ mlsStatus: 'Active' }), clk)[0]).toMatchObject({
      state: 'blocked',
      detail: 'Active: Represented — do not solicit',
    });
  });
  it('never checked blocks', () => {
    expect(codes(ready({ mlsStatusCheckedAt: null }))).toEqual(['mls_not_verified']);
  });
});

describe('midnight rollover', () => {
  const c = ready({ mlsStatusCheckedAt: '2026-12-17T04:59:00Z' }); // 11:59 PM Eastern, Dec 16
  it('a check at 11:59 PM is valid until local midnight', () => {
    expect(mlsVerifiedToday(c, { now: new Date('2026-12-17T04:59:30Z'), timeZone: tz })).toBe(true);
  });
  it('goes stale at 12:00 AM local, even though UTC already rolled over hours earlier', () => {
    expect(mlsVerifiedToday(c, { now: new Date('2026-12-17T05:00:00Z'), timeZone: tz })).toBe(
      false,
    );
    // A check made at 8 PM Eastern (already "tomorrow" in UTC) still counts today.
    const evening = ready({ mlsStatusCheckedAt: '2026-12-17T01:00:00Z' });
    expect(mlsVerifiedToday(evening, { now: new Date('2026-12-17T03:00:00Z'), timeZone: tz })).toBe(
      true,
    );
  });
  it('a check from yesterday blocks the queue today', () => {
    expect(codes(ready({ mlsStatusCheckedAt: '2026-12-15T20:00:00Z' }))).toEqual([
      'mls_not_verified',
    ]);
  });
});

describe('other gate rules', () => {
  it('requires the owner of record', () => {
    expect(codes(ready({ ownerOfRecord: null }))).toEqual(['no_owner']);
  });
  it('requires LLC officers only for LLC owners', () => {
    expect(codes(ready({ isLLC: true }))).toEqual(['no_llc_officers']);
    expect(codes(ready({ isLLC: true, llcOfficers: 'Pat (MGR)' }))).toEqual([]);
  });
  it('blocks off-limits contacts', () => {
    expect(codes(ready({ offLimitsReason: 'Listed by 1 Palm Realty' }))).toEqual(['off_limits']);
  });
  it('Do Not Contact removes the contact from every queue, any type', () => {
    expect(codes(ready({ stage: 'Do Not Contact' }))).toEqual(['do_not_contact']);
    const buyer = makeContact({ type: 'buyer', phones: [{ number: '7275550100' }] }, NOW);
    expect(queueEligibility(buyer, clk).eligible).toBe(true);
    expect(codes({ ...buyer, offLimitsReason: 'x' })).toEqual(['off_limits']);
  });
  it('blocks clients and dead expireds from the expired queue', () => {
    expect(codes(ready({ stage: 'Agreement Signed' }))).toEqual(['stage']);
    expect(codes(ready({ stage: 'Dead' }))).toEqual(['stage']);
  });
  it('excludes numbers on the internal do-not-call list', () => {
    const c = ready();
    const blocked = { ...c, phones: c.phones.map((p) => ({ ...p, internalDnc: true })) };
    expect(codes(blocked)).toEqual(['no_callable_phone']);
    expect(queueEligibility(blocked, clk).reasons[0]?.label).toMatch(/do-not-call list/);
    const mixed = {
      ...c,
      phones: [
        ...blocked.phones,
        {
          ...c.phones[0],
          id: 'x',
          number: '7275550101',
          internalDnc: false,
        } as Contact['phones'][number],
      ],
    };
    expect(codes(mixed)).toEqual([]);
    expect(codes(ready({ phones: [] }))).toEqual(['no_callable_phone']);
  });
  it('DNC tick is advisory: an unchecked number never blocks', () => {
    const c = ready();
    expect(c.phones[0]?.dncChecked).toBe(false);
    expect(queueEligibility(c, clk).eligible).toBe(true);
    expect(prepChecklist(c, clk)[4]?.state).toBe('warn');
  });
});

describe('phone permissions', () => {
  it('texting needs consent; DNC clearance is never consent', () => {
    expect(canText({ internalDnc: false, textConsent: false })).toBe(false);
    expect(canText({ internalDnc: false, textConsent: true })).toBe(true);
    expect(canText({ internalDnc: true, textConsent: true })).toBe(false);
    expect(canCall({ internalDnc: true })).toBe(false);
  });
});

describe('skip trace window', () => {
  it('opens only when the planned call is today through two days out', () => {
    expect(skipTraceWindowOpen({ plannedCallBy: null }, clk)).toBe(false);
    expect(skipTraceWindowOpen({ plannedCallBy: '2026-12-15' }, clk)).toBe(false);
    expect(skipTraceWindowOpen({ plannedCallBy: '2026-12-16' }, clk)).toBe(true);
    expect(skipTraceWindowOpen({ plannedCallBy: '2026-12-18' }, clk)).toBe(true);
    expect(skipTraceWindowOpen({ plannedCallBy: '2026-12-19' }, clk)).toBe(false);
  });
  it('six-month follow-up clamps to month end', () => {
    expect(sixMonthsFrom('2026-12-16')).toBe('2027-06-16');
    expect(sixMonthsFrom('2026-08-31')).toBe('2027-02-28');
  });
});

describe('compliance API', () => {
  function setup() {
    const { db, repos, now } = memoryRepos(NOW);
    const app = buildApp({
      db,
      repos,
      dbPath: ':memory:',
      backupDir: fs.mkdtempSync(path.join(os.tmpdir(), 'pg-')),
      clock: () => now,
    });
    return { app, repos };
  }

  it('verifying MLS today puts a prepped contact in the queue; Active suggests a 6-month follow-up', async () => {
    const { app, repos } = setup();
    const c = repos.contacts.create({
      type: 'expired',
      ownerOfRecord: 'X',
      mlsStatus: 'Expired',
      phones: [{ number: '7275550100' }],
    });
    let d = (await app.inject({ url: `/api/contacts/${c.id}` })).json();
    expect(d.eligibility.reasons.map((r: { code: string }) => r.code)).toEqual([
      'mls_not_verified',
    ]);
    expect(d.prep).toHaveLength(5);

    const v = (
      await app.inject({
        method: 'POST',
        url: `/api/contacts/${c.id}/mls`,
        payload: { status: 'Expired' },
      })
    ).json();
    expect(v.suggestFollowUpOn).toBeNull();
    d = (await app.inject({ url: `/api/contacts/${c.id}` })).json();
    expect(d.eligibility.eligible).toBe(true);
    expect(d.activities[0].notes).toBe('MLS status verified: Expired');

    const relisted = (
      await app.inject({
        method: 'POST',
        url: `/api/contacts/${c.id}/mls`,
        payload: { status: 'Active' },
      })
    ).json();
    expect(relisted.suggestFollowUpOn).toBe('2027-06-16');
    d = (await app.inject({ url: `/api/contacts/${c.id}` })).json();
    expect(d.eligibility.eligible).toBe(false);

    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/contacts/${c.id}/mls`,
          payload: { status: 'Gone' },
        })
      ).statusCode,
    ).toBe(400);
  });

  it('Verify today lists stale expireds in calling stages and bulk-verifies them', async () => {
    const { app, repos } = setup();
    const a = repos.contacts.create({
      type: 'expired',
      stage: 'Prep',
      firstName: 'A',
      ownerOfRecord: 'A',
      phones: [{ number: '7275550100' }],
    });
    const b = repos.contacts.create({ type: 'expired', stage: 'Attempting', firstName: 'B' });
    repos.contacts.create({ type: 'expired', stage: 'Dead', firstName: 'Dead' });
    repos.contacts.create({
      type: 'expired',
      stage: 'Prep',
      firstName: 'Off',
      offLimitsReason: 'Family',
    });
    repos.contacts.create({
      type: 'expired',
      stage: 'Prep',
      firstName: 'Done',
      mlsStatus: 'Expired',
      mlsStatusCheckedAt: NOW.toISOString(),
    });
    repos.contacts.create({
      type: 'expired',
      stage: 'Prep',
      firstName: 'Relisted',
      mlsStatus: 'Active',
      mlsStatusCheckedAt: '2026-12-10T15:00:00Z',
      nextFollowUpAt: '2027-06-10T13:00:00Z',
    });
    repos.contacts.create({ type: 'buyer', firstName: 'Buyer' });

    const rows = (await app.inject({ url: '/api/verify-today' })).json();
    expect(rows.map((r: { name: string }) => r.name)).toEqual(['A', 'B']);
    expect(rows[1].otherBlocks).toEqual(['No owner of record', 'No phone number']);

    const bulk = await app.inject({
      method: 'POST',
      url: '/api/mls/bulk',
      payload: { ids: [a.id, b.id], status: 'Canceled' },
    });
    expect(bulk.json().updated).toBe(2);
    expect((await app.inject({ url: '/api/verify-today' })).json()).toEqual([]);
    expect(repos.contacts.get(a.id)?.mlsStatus).toBe('Canceled');
  });

  it('skip trace is refused outside the 2-day window and logs a credit inside it', async () => {
    const { app, repos } = setup();
    const c = repos.contacts.create({ type: 'expired', plannedCallBy: '2026-12-21' });
    const early = await app.inject({
      method: 'POST',
      url: `/api/contacts/${c.id}/skip-traced`,
      payload: {},
    });
    expect(early.statusCode).toBe(409);
    expect(repos.skipLedger.listAll()).toHaveLength(0);

    repos.contacts.update(c.id, { plannedCallBy: '2026-12-17' });
    const ok = (
      await app.inject({
        method: 'POST',
        url: `/api/contacts/${c.id}/skip-traced`,
        payload: { match: 'High' },
      })
    ).json();
    expect(ok.skipType).toBe('name');
    expect(ok.skipMatch).toBe('High');
    expect(repos.skipLedger.listAll()).toEqual([
      expect.objectContaining({ contactId: c.id, date: '2026-12-16', searchType: 'name' }),
    ]);
    expect(repos.activities.listForContact(c.id)[0]?.kind).toBe('skip_trace');
  });

  it('ticks DNC per number and adds numbers to the internal list permanently', async () => {
    const { app, repos } = setup();
    const c = repos.contacts.create({
      type: 'sphere',
      phones: [{ number: '7275550100' }, { number: '7275550101' }],
    });
    const p0 = c.phones[0]?.id;
    const t = (
      await app.inject({
        method: 'POST',
        url: `/api/contacts/${c.id}/phones/${p0}/dnc-checked`,
        payload: { checked: true },
      })
    ).json();
    expect(t.phones[0]).toMatchObject({ dncChecked: true, dncCheckedAt: NOW.toISOString() });
    expect(t.phones[1].dncChecked).toBe(false);

    const add = await app.inject({
      method: 'POST',
      url: '/api/dnc',
      payload: { number: '(727) 555-0101', reason: 'Asked not to be called', contactId: c.id },
    });
    expect(add.statusCode).toBe(201);
    expect(repos.contacts.get(c.id)?.phones.map((p) => p.internalDnc)).toEqual([false, true]);
    expect((await app.inject({ url: '/api/dnc' })).json()).toEqual([
      expect.objectContaining({ number: '7275550101' }),
    ]);
    expect(
      (await app.inject({ method: 'POST', url: '/api/dnc', payload: { number: '123' } }))
        .statusCode,
    ).toBe(400);
  });
});
