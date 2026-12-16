import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Activity, ContactType, Deal } from '../src/shared/types.ts';
import { countPeriod, funnel, scoreboard, streak, weekStart } from '../src/shared/stats.ts';
import { DEFAULT_SETTINGS } from '../src/shared/settings.ts';
import { buildApp } from '../src/server/app.ts';
import { memoryRepos } from './helpers.ts';

const TZ = 'America/New_York';
const many = (date: string, n: number) => Array.from({ length: n }, () => date);

describe('streak', () => {
  // 2026-12-14 is a Monday; 12-12/13 and 12-19/20 are weekends.
  it('counts consecutive weekdays at or above the minimum; weekends neither count nor break', () => {
    const dates = [
      ...many('2026-12-10', 10), // Thu
      ...many('2026-12-11', 12), // Fri
      ...many('2026-12-14', 10), // Mon
      ...many('2026-12-15', 10), // Tue
    ];
    const s = streak(dates, 10, '2026-12-15');
    expect(s).toMatchObject({ current: 4, longest: 4, todayDials: 10, todayMet: true });
  });

  it("today in progress doesn't break it; a missed weekday does", () => {
    const dates = [...many('2026-12-14', 10), ...many('2026-12-15', 10), ...many('2026-12-16', 3)];
    expect(streak(dates, 10, '2026-12-16')).toMatchObject({
      current: 2,
      todayDials: 3,
      todayMet: false,
    });
    // Next day: Wednesday was missed, so the streak is gone.
    expect(streak(dates, 10, '2026-12-17').current).toBe(0);
    expect(streak(dates, 10, '2026-12-17').longest).toBe(2);
  });

  it('weekend dials do not count, and on a weekend the Friday run stands', () => {
    const dates = [...many('2026-12-18', 10), ...many('2026-12-19', 30)];
    const sat = streak(dates, 10, '2026-12-19');
    expect(sat).toMatchObject({ current: 1, isWeekday: false, todayMet: false });
    expect(streak(dates, 10, '2026-12-21').current).toBe(1); // Monday morning, nothing yet
  });

  it('weeks start on Monday', () => {
    expect(weekStart('2026-12-16')).toBe('2026-12-14');
    expect(weekStart('2026-12-20')).toBe('2026-12-14');
    expect(weekStart('2026-12-21')).toBe('2026-12-21');
  });

  it('longest remembers an older, longer run', () => {
    const dates = [
      ...['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06'].flatMap((d) =>
        many(d, 10),
      ),
      ...many('2026-12-15', 10),
    ];
    expect(streak(dates, 10, '2026-12-15')).toMatchObject({ current: 1, longest: 5 });
  });
});

function act(kind: Activity['kind'], ts: string, over: Partial<Activity> = {}) {
  return { kind, timestamp: ts, outcome: null, contactId: null, ...over };
}

describe('counts, scoreboard and funnel', () => {
  const types = new Map<string, ContactType>([
    ['s1', 'sphere'],
    ['e1', 'expired'],
  ]);
  const deals: Pick<Deal, 'status' | 'closedDate'>[] = [
    { status: 'closed', closedDate: '2026-12-15' },
    { status: 'pending', closedDate: null }, // e.g. moved back to pending: not a closing
    { status: 'closed', closedDate: '2026-12-01' }, // outside the week
  ];
  const acts = [
    act('dial', '2026-12-14T15:00:00Z', { outcome: 'no_answer', contactId: 'e1' }),
    act('dial', '2026-12-14T15:05:00Z', { outcome: 'conversation', contactId: 'e1' }),
    act('dial', '2026-12-14T15:10:00Z', { outcome: 'appointment_set', contactId: 'e1' }),
    act('appointment_set', '2026-12-14T15:10:00Z', { contactId: 'e1' }),
    act('dial', '2026-12-15T15:00:00Z', { outcome: 'voicemail', contactId: 's1' }),
    act('conversation', '2026-12-15T16:00:00Z'),
    act('open_house', '2026-12-13T18:00:00Z'), // Sunday before: not this week
    act('agreement_signed', '2026-12-16T02:00:00Z'), // 9 PM on the 15th in New York
    act('closing', '2026-12-10T15:00:00Z'), // log entries never count as closings
  ];

  it('counts this week by local date; closings come from closed deals only', () => {
    const c = countPeriod(acts, deals, types, '2026-12-14', '2026-12-20', TZ);
    expect(c).toEqual({
      dials: 4,
      conversations: 3, // two live dial outcomes + one logged conversation
      appointmentsSet: 1, // the activity, not the dial that produced it
      appointmentsHeld: 0,
      openHouses: 0,
      agreements: 1,
      closings: 1,
      sphereCalls: 1,
    });
    const rows = scoreboard(c, DEFAULT_SETTINGS.weeklyTargets);
    expect(rows.map((r) => [r.key, r.value, r.target])).toEqual([
      ['liveConversations', 3, 20],
      ['listingAppointmentsHeld', 0, 1],
      ['openHouses', 0, 1],
      ['sphereCalls', 1, 10],
    ]);
  });

  it('funnel rates and the weakest step', () => {
    const steps = funnel({
      dials: 200,
      conversations: 20,
      appointmentsSet: 4,
      appointmentsHeld: 0,
      openHouses: 0,
      agreements: 2,
      closings: 1,
      sphereCalls: 0,
    });
    expect(steps.map((s) => s.rate)).toEqual([null, 0.1, 0.2, 0.5, 0.5]);
    expect(steps.filter((s) => s.weakest).map((s) => s.label)).toEqual(['Conversations']);
  });

  it('funnel with zeros: no rate after an empty step, no weakest when nothing to compare', () => {
    const zero = funnel({
      dials: 0,
      conversations: 0,
      appointmentsSet: 0,
      appointmentsHeld: 0,
      openHouses: 0,
      agreements: 0,
      closings: 0,
      sphereCalls: 0,
    });
    expect(zero.every((s) => s.rate === null && !s.weakest)).toBe(true);
    const partial = funnel({
      dials: 50,
      conversations: 5,
      appointmentsSet: 0,
      appointmentsHeld: 0,
      openHouses: 0,
      agreements: 0,
      closings: 0,
      sphereCalls: 0,
    });
    expect(partial.map((s) => s.rate)).toEqual([null, 0.1, 0, null, null]);
    expect(partial.find((s) => s.weakest)?.label).toBe('Appointments set');
  });
});

describe('dashboard API and milestones', () => {
  it('returns streak, income, week, funnel, tasks, skip and calendar in one call', async () => {
    const NOW = new Date('2026-12-16T20:00:00Z');
    const { db, repos } = memoryRepos(NOW);
    const app = buildApp({
      db,
      repos,
      dbPath: ':memory:',
      backupDir: fs.mkdtempSync(path.join(os.tmpdir(), 'pds-')),
      clock: () => NOW,
    });
    const c = repos.contacts.create({ type: 'buyer', firstName: 'Bo', stage: 'Lead' });
    for (let i = 0; i < 10; i++) {
      repos.activities.add({
        contactId: c.id,
        timestamp: `2026-12-16T1${i % 10}:00:00.000Z`,
        kind: 'dial',
        outcome: 'no_answer',
        notes: null,
      });
    }
    // Agreement signed from the contact screen moves the buyer forward.
    await app.inject({
      method: 'POST',
      url: '/api/activities',
      payload: { contactId: c.id, kind: 'agreement_signed' },
    });
    expect(repos.contacts.get(c.id)).toMatchObject({
      stage: 'Agreement Signed',
      agreementSigned: true,
    });

    const d = (await app.inject({ url: '/api/dashboard' })).json();
    expect(d.today).toBe('2026-12-16');
    expect(d.streak).toMatchObject({ current: 1, todayDials: 10, todayMet: true });
    expect(d.week.counts).toMatchObject({ dials: 10, agreements: 1, closings: 0 });
    expect(d.funnel.steps).toHaveLength(5);
    expect(d.income).toMatchObject({ ytd: 0, yearlyGoal: 100_000 });
    expect(d.skip).toMatchObject({ allowance: 100, usedToday: 0 });
    expect(d.calendar).toMatchObject({ lastExportAt: null });
    expect(d.queueCount).toBe(0);
  });
});
