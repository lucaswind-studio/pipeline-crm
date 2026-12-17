import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { boardLine, buildBoard, BOARD_LINES } from '../src/shared/board.ts';
import { applyOutcome } from '../src/shared/cadence.ts';
import { makeContact } from '../src/shared/contact.ts';
import { DEFAULT_SETTINGS } from '../src/shared/settings.ts';
import type { ContactSummary, Stage } from '../src/shared/types.ts';
import { buildApp } from '../src/server/app.ts';
import { memoryRepos } from './helpers.ts';

const NOW = new Date('2026-12-17T15:00:00Z');
const clk = { now: NOW, timeZone: 'America/New_York' };

function summary(stage: Stage, over: Partial<ContactSummary> = {}): ContactSummary {
  return {
    id: stage,
    type: 'expired',
    stage,
    firstName: 'A',
    lastName: 'B',
    ownerOfRecord: null,
    propertyAddress: null,
    city: null,
    primaryPhone: null,
    lastContactedAt: null,
    nextFollowUpAt: null,
    archived: false,
    offLimits: false,
    isDemo: false,
    tags: [],
    ...over,
  };
}

describe('pipeline board lines', () => {
  it('maps expired stages to the five lines', () => {
    const line = (s: Stage) => boardLine({ type: 'expired', stage: s });
    expect(line('Attempting')).toBe('contacted');
    expect(line('Long-Term Follow-Up')).toBe('contacted');
    expect(line('In Conversation')).toBe('conversation');
    expect(line('Listing Appointment Set')).toBe('appointment');
    expect(line('Listing Appointment Held')).toBe('appointment');
    expect(line('Agreement Signed')).toBe('appointment');
    expect(line('On Market')).toBe('on_market');
    expect(line('Sold')).toBe('sold');
    for (const s of ['New', 'Prep', 'Dead', 'Do Not Contact'] as const) expect(line(s)).toBeNull();
    expect(boardLine({ type: 'buyer', stage: 'In Conversation' })).toBeNull();
  });

  it('groups, counts what is off the board, skips archived, newest contact first', () => {
    const b = buildBoard([
      summary('Attempting', { id: 'old', lastContactedAt: '2026-12-01T00:00:00Z' }),
      summary('Attempting', { id: 'new', lastContactedAt: '2026-12-15T00:00:00Z' }),
      summary('Sold'),
      summary('New'),
      summary('Prep'),
      summary('Dead'),
      summary('In Conversation', { archived: true }),
      summary('In Conversation', { type: 'buyer' }),
    ]);
    expect(b.lines.contacted.map((c) => c.id)).toEqual(['new', 'old']);
    expect(b.lines.sold).toHaveLength(1);
    expect(b.lines.conversation).toHaveLength(0);
    expect(b.notCalledYet).toBe(2);
    expect(b.closedOut).toBe(1);
    expect(BOARD_LINES).toHaveLength(5);
  });
});

describe('cards never slide backwards on their own', () => {
  const contact = (stage: Stage) =>
    makeContact(
      { type: 'expired', stage, firstName: 'Ann', phones: [{ number: '7275550100' }] },
      NOW,
    );

  it('a conversation call with an on-market or sold owner keeps their stage', () => {
    for (const s of ['Agreement Signed', 'On Market', 'Sold'] as const) {
      expect(
        applyOutcome(contact(s), { outcome: 'conversation' }, clk, DEFAULT_SETTINGS).patch.stage,
      ).toBeUndefined();
      expect(
        applyOutcome(contact(s), { outcome: 'appointment_set' }, clk, DEFAULT_SETTINGS).patch.stage,
      ).toBeUndefined();
    }
    expect(
      applyOutcome(contact('Attempting'), { outcome: 'conversation' }, clk, DEFAULT_SETTINGS).patch
        .stage,
    ).toBe('In Conversation');
  });
});

function app() {
  const { db, repos, now } = memoryRepos(NOW);
  const a = buildApp({
    db,
    repos,
    dbPath: ':memory:',
    backupDir: fs.mkdtempSync(path.join(os.tmpdir(), 'pbd-')),
    clock: () => now,
  });
  return { a, repos };
}

describe('board stages through the API', () => {
  it('accepts On Market and Sold, and logging an appointment does not pull a listed home back', async () => {
    const { a, repos } = app();
    const c = repos.contacts.create({
      type: 'expired',
      firstName: 'Ann',
      stage: 'Agreement Signed',
    });
    const r = await a.inject({
      method: 'PATCH',
      url: `/api/contacts/${c.id}`,
      payload: { stage: 'On Market' },
    });
    expect(r.statusCode).toBe(200);
    await a.inject({
      method: 'POST',
      url: '/api/activities',
      payload: { contactId: c.id, kind: 'appointment_set' },
    });
    expect(repos.contacts.get(c.id)?.stage).toBe('On Market');
  });

  it('closing a listing deal moves the expired owner to Sold', async () => {
    const { a, repos } = app();
    const c = repos.contacts.create({ type: 'expired', firstName: 'Ann', stage: 'On Market' });
    const created = (
      await a.inject({
        method: 'POST',
        url: '/api/deals',
        payload: { side: 'listing', salePrice: 400_000, contactId: c.id },
      })
    ).json();
    expect(repos.contacts.get(c.id)?.stage).toBe('On Market');
    await a.inject({
      method: 'PATCH',
      url: `/api/deals/${created.deal.id}`,
      payload: { status: 'closed' },
    });
    expect(repos.contacts.get(c.id)?.stage).toBe('Sold');
  });
});
