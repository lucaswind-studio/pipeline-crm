import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Deal } from '../src/shared/types.ts';
import { grossCommission, incomeSummary, quarterOf, takeHome } from '../src/shared/income.ts';
import { DEFAULT_SETTINGS, planningTakeHome } from '../src/shared/settings.ts';
import { buildApp } from '../src/server/app.ts';
import { memoryRepos } from './helpers.ts';

const NOW = new Date('2026-12-16T15:00:00Z');

function deal(over: Partial<Deal> = {}): Deal {
  return {
    id: over.id ?? 'd',
    contactId: null,
    side: 'listing',
    salePrice: 375_000,
    commissionPct: 2.5,
    splitPct: 50,
    status: 'closed',
    closedDate: '2026-11-20',
    createdAt: NOW.toISOString(),
    ...over,
  };
}

describe('income math', () => {
  it('take-home = price × commission × split', () => {
    expect(grossCommission(deal())).toBe(9375);
    expect(takeHome(deal())).toBe(4687.5);
    expect(takeHome(deal({ salePrice: 333_333, commissionPct: 3, splitPct: 70 }))).toBe(6999.99);
    expect(planningTakeHome(DEFAULT_SETTINGS)).toBe(4687.5);
  });

  it('quarters', () => {
    expect(
      ['2027-01-01', '2027-03-31', '2027-04-01', '2027-09-30', '2027-12-31'].map(quarterOf),
    ).toEqual([0, 0, 1, 2, 3]);
  });

  it('only closed deals in this year count; pending is separate; fell-through ignored', () => {
    const s = incomeSummary(
      [
        deal({ id: 'a', closedDate: '2026-11-20' }), // Q4 2026
        deal({ id: 'b', closedDate: '2026-02-10' }), // Q1 2026
        deal({ id: 'c', closedDate: '2025-12-30' }), // last year
        deal({ id: 'd', status: 'pending', closedDate: null, salePrice: 400_000 }),
        deal({ id: 'e', status: 'fell_through', closedDate: null }),
        deal({ id: 'f', status: 'closed', closedDate: '2026-12-20' }), // future: not yet
      ],
      DEFAULT_SETTINGS,
      '2026-12-16',
    );
    expect(s).toMatchObject({
      year: 2026,
      quarter: 3,
      ytd: 9375,
      quarterClosed: 4687.5,
      quarterTarget: 25_000,
      yearlyGoal: 100_000,
      pending: 5000,
      closedCount: 2,
      pendingCount: 1,
    });
  });

  it('year boundary: on Jan 1 the YTD starts from zero', () => {
    const s = incomeSummary([deal({ closedDate: '2026-12-31' })], DEFAULT_SETTINGS, '2027-01-01');
    expect(s.ytd).toBe(0);
    expect(s.quarter).toBe(0);
  });
});

describe('deals API', () => {
  function app() {
    const { db, repos, now } = memoryRepos(NOW);
    const a = buildApp({
      db,
      repos,
      dbPath: ':memory:',
      backupDir: fs.mkdtempSync(path.join(os.tmpdir(), 'pdl-')),
      clock: () => now,
    });
    return { a, repos };
  }

  it('defaults commission and split from settings; closing logs a closing and celebrates', async () => {
    const { a, repos } = app();
    const buyer = repos.contacts.create({
      type: 'buyer',
      firstName: 'Bea',
      stage: 'Under Contract',
    });
    const created = (
      await a.inject({
        method: 'POST',
        url: '/api/deals',
        payload: { side: 'buyer', salePrice: 400_000, contactId: buyer.id },
      })
    ).json();
    expect(created.celebrate).toBe(false);
    expect(created.deal).toMatchObject({
      commissionPct: 2.5,
      splitPct: 50,
      status: 'pending',
      takeHome: 5000,
      contactName: 'Bea',
    });

    const closed = (
      await a.inject({
        method: 'PATCH',
        url: `/api/deals/${created.deal.id}`,
        payload: { status: 'closed' },
      })
    ).json();
    expect(closed.celebrate).toBe(true);
    expect(closed.deal.closedDate).toBe('2026-12-16');
    expect(repos.activities.listForContact(buyer.id).map((x) => x.kind)).toContain('closing');
    expect(repos.contacts.get(buyer.id)?.stage).toBe('Closed');

    // Saving again doesn't celebrate or log twice.
    const again = (
      await a.inject({
        method: 'PATCH',
        url: `/api/deals/${created.deal.id}`,
        payload: { salePrice: 410_000 },
      })
    ).json();
    expect(again.celebrate).toBe(false);
    expect(again.deal.takeHome).toBe(5125);
    expect(
      repos.activities.listForContact(buyer.id).filter((x) => x.kind === 'closing'),
    ).toHaveLength(1);

    const list = (await a.inject({ url: '/api/deals' })).json();
    expect(list.summary.ytd).toBe(5125);
    expect(list.summary.pending).toBe(0);
  });

  it('back to pending clears the closed date and drops it from income', async () => {
    const { a } = app();
    const c = (
      await a.inject({
        method: 'POST',
        url: '/api/deals',
        payload: {
          side: 'listing',
          salePrice: 300_000,
          status: 'closed',
          closedDate: '2026-12-01',
        },
      })
    ).json();
    expect(c.celebrate).toBe(true);
    const p = (
      await a.inject({
        method: 'PATCH',
        url: `/api/deals/${c.deal.id}`,
        payload: { status: 'pending' },
      })
    ).json();
    expect(p.deal.closedDate).toBeNull();
    const list = (await a.inject({ url: '/api/deals' })).json();
    expect(list.summary).toMatchObject({ ytd: 0, pending: 3750 });
  });

  it('rejects bad input', async () => {
    const { a } = app();
    const post = (payload: object) => a.inject({ method: 'POST', url: '/api/deals', payload });
    expect((await post({ side: 'listing', salePrice: 0 })).statusCode).toBe(400);
    expect((await post({ side: 'both', salePrice: 1 })).statusCode).toBe(400);
    expect((await post({ side: 'listing', salePrice: 1, splitPct: 120 })).statusCode).toBe(400);
    expect((await post({ side: 'listing', salePrice: 1, contactId: 'nope' })).statusCode).toBe(400);
    expect(
      (await post({ side: 'listing', salePrice: 1, status: 'closed', closedDate: '2027-01-05' }))
        .statusCode,
    ).toBe(400);
    expect(
      (await a.inject({ method: 'PATCH', url: '/api/deals/nope', payload: {} })).statusCode,
    ).toBe(404);
  });
});
