import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ICAL from 'ical.js';
import type { Contact, Task } from '../src/shared/types.ts';
import { makeContact } from '../src/shared/contact.ts';
import { compareTasks, nextDueDate, taskGroup } from '../src/shared/tasks.ts';
import {
  buildIcs,
  calendarItems,
  calendarRange,
  escapeText,
  fingerprint,
  foldLine,
} from '../src/shared/ics.ts';
import { DEFAULT_SETTINGS } from '../src/shared/settings.ts';
import { buildApp } from '../src/server/app.ts';
import { memoryRepos } from './helpers.ts';

const NOW = new Date('2026-12-16T15:00:00Z'); // 10:00 AM in New York
const TZ = 'America/New_York';
const clk = { now: NOW, timeZone: TZ };

function task(over: Partial<Task> = {}): Task {
  return {
    id: over.id ?? 't1',
    title: 'Send CMA',
    dueDate: '2026-12-18',
    dueTime: null,
    priority: 'normal',
    status: 'open',
    contactId: null,
    recurrence: null,
    completedAt: null,
    createdAt: NOW.toISOString(),
    ...over,
  };
}

function contact(over: Partial<Contact> = {}): Contact {
  return {
    ...makeContact({ type: 'expired', firstName: 'Jane', lastName: 'Doe' }, NOW),
    propertyAddress: '12 Secret St',
    phones: [
      {
        id: 'p1',
        number: '7275550100',
        label: 'Mobile',
        source: 'manual',
        dncChecked: false,
        dncCheckedAt: null,
        internalDnc: false,
        textConsent: false,
      },
    ],
    ...over,
  };
}

describe('recurring tasks', () => {
  it('steps daily, weekly, monthly and weekdays', () => {
    expect(nextDueDate('2026-12-16', { freq: 'daily', interval: 1 }, '2026-12-16')).toBe(
      '2026-12-17',
    );
    expect(nextDueDate('2026-12-16', { freq: 'weekly', interval: 2 }, '2026-12-16')).toBe(
      '2026-12-30',
    );
    // Friday -> Monday
    expect(nextDueDate('2026-12-18', { freq: 'weekdays', interval: 1 }, '2026-12-18')).toBe(
      '2026-12-21',
    );
    // Jan 31 -> Feb 28 (clamped)
    expect(nextDueDate('2027-01-31', { freq: 'monthly', interval: 1 }, '2027-01-31')).toBe(
      '2027-02-28',
    );
  });

  it('finishing an overdue task schedules the next one after today', () => {
    expect(nextDueDate('2026-12-10', { freq: 'daily', interval: 1 }, '2026-12-16')).toBe(
      '2026-12-17',
    );
  });

  it('finishing early still moves one step forward', () => {
    expect(nextDueDate('2026-12-20', { freq: 'weekly', interval: 1 }, '2026-12-16')).toBe(
      '2026-12-27',
    );
  });

  it('groups and sorts', () => {
    expect(taskGroup(task({ dueDate: '2026-12-15' }), '2026-12-16')).toBe('overdue');
    expect(taskGroup(task({ dueDate: '2026-12-16' }), '2026-12-16')).toBe('today');
    expect(taskGroup(task({ dueDate: '2026-12-17' }), '2026-12-16')).toBe('upcoming');
    expect(taskGroup(task({ status: 'done', dueDate: '2026-12-01' }), '2026-12-16')).toBe('done');
    const sorted = [
      task({ id: 'c', dueDate: '2026-12-16', dueTime: null, priority: 'high' }),
      task({ id: 'b', dueDate: '2026-12-16', dueTime: '09:00' }),
      task({ id: 'a', dueDate: '2026-12-15' }),
    ].sort(compareTasks);
    expect(sorted.map((t) => t.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('calendar items', () => {
  const range = calendarRange(clk, 30);
  const base = { tasks: [] as Task[], contacts: [] as Contact[], lastDial: new Map() };

  it('date-only tasks land at the default local time, in UTC, including across DST', () => {
    const items = calendarItems(
      { ...base, tasks: [task(), task({ id: 't2', dueDate: '2027-01-10', dueTime: '14:15' })] },
      DEFAULT_SETTINGS,
      clk,
      calendarRange(clk, 60),
    );
    expect(items[0]?.start).toBe('2026-12-18T14:00:00.000Z'); // 9:00 EST
    expect(items[1]?.start).toBe('2027-01-10T19:15:00.000Z');
    const summer = calendarItems(
      { ...base, tasks: [task({ dueDate: '2027-07-01' })] },
      DEFAULT_SETTINGS,
      { now: new Date('2027-06-20T15:00:00Z'), timeZone: TZ },
      calendarRange({ now: new Date('2027-06-20T15:00:00Z'), timeZone: TZ }, 30),
    );
    expect(summer[0]?.start).toBe('2027-07-01T13:00:00.000Z'); // 9:00 EDT
  });

  it('keeps only open items inside the range', () => {
    const items = calendarItems(
      {
        ...base,
        tasks: [
          task({ id: 'past', dueDate: '2026-12-15' }),
          task({ id: 'done', status: 'done' }),
          task({ id: 'far', dueDate: '2027-02-20' }),
          task({ id: 'ok' }),
        ],
      },
      DEFAULT_SETTINGS,
      clk,
      range,
    );
    expect(items.map((i) => i.uid)).toEqual(['task-ok@pipeline.local']);
  });

  it('labels call-backs and listing appointments; skips cadence retries and closed stages', () => {
    const at = '2026-12-20T15:00:00.000Z';
    const cb = contact({ id: 'cb', stage: 'In Conversation', nextFollowUpAt: at });
    const appt = contact({ id: 'ap', stage: 'Listing Appointment Set', nextFollowUpAt: at });
    const retry = contact({ id: 'rt', stage: 'Attempting', nextFollowUpAt: at });
    const dnc = contact({ id: 'dn', stage: 'Do Not Contact', nextFollowUpAt: at });
    const items = calendarItems(
      {
        ...base,
        contacts: [cb, appt, retry, dnc],
        lastDial: new Map([['cb', { outcome: 'call_back_later' as const }]]),
      },
      DEFAULT_SETTINGS,
      clk,
      range,
    );
    expect(items.map((i) => i.summary).sort()).toEqual([
      '[Pipeline] Call back: Jane Doe',
      '[Pipeline] Listing appointment: Jane Doe',
    ]);
  });

  it('description has the name and task only; phone only when the setting is on', () => {
    const c = contact({ id: 'c1' });
    const input = { ...base, contacts: [c], tasks: [task({ contactId: 'c1' })] };
    const off = calendarItems(input, DEFAULT_SETTINGS, clk, range);
    expect(off[0]?.description).toBe('Jane Doe\nSend CMA');
    expect(off[0]?.description).not.toContain('Secret');
    const on = calendarItems(
      input,
      { ...DEFAULT_SETTINGS, calendarIncludePhone: true },
      clk,
      range,
    );
    expect(on[0]?.description).toBe('Jane Doe\nSend CMA\n(727) 555-0100');
  });
});

describe('ICS output', () => {
  const items = calendarItems(
    {
      tasks: [task({ title: 'Call Jane; bring comps, CMA\\notes — ünïcødé ' + 'x'.repeat(80) })],
      contacts: [],
      lastDial: new Map(),
    },
    DEFAULT_SETTINGS,
    clk,
    calendarRange(clk, 30),
  );
  const ics = buildIcs(items, NOW);

  it('is valid RFC 5545: CRLF lines of at most 75 octets, required properties', () => {
    expect(ics.endsWith('\r\n')).toBe(true);
    expect(ics.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
    for (const line of ics.split('\r\n')) {
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    }
    expect(ics).not.toContain('VALARM');
    const comp = new ICAL.Component(ICAL.parse(ics));
    expect(comp.getFirstPropertyValue('version')).toBe('2.0');
    expect(comp.getFirstPropertyValue('prodid')).toBeTruthy();
    const ev = comp.getFirstSubcomponent('vevent');
    expect(ev).not.toBeNull();
    const event = new ICAL.Event(ev as ICAL.Component);
    expect(event.uid).toBe('task-t1@pipeline.local');
    expect(event.summary).toBe(
      '[Pipeline] Call Jane; bring comps, CMA\\notes — ünïcødé ' + 'x'.repeat(80),
    );
    expect(event.startDate.toJSDate().toISOString()).toBe('2026-12-18T14:00:00.000Z');
    expect(event.endDate.toJSDate().toISOString()).toBe('2026-12-18T14:30:00.000Z');
    expect(ev?.getFirstPropertyValue('dtstamp')).toBeTruthy();
  });

  it('UIDs are stable across exports and SEQUENCE increases', () => {
    const later = buildIcs(items, new Date(NOW.getTime() + 3_600_000));
    const uid = (s: string) => /UID:(.*)\r\n/.exec(s)?.[1];
    const seq = (s: string) => Number(/SEQUENCE:(\d+)/.exec(s)?.[1]);
    expect(uid(later)).toBe(uid(ics));
    expect(seq(later)).toBeGreaterThan(seq(ics));
  });

  it('escapes and folds', () => {
    expect(escapeText('a,b;c\\d\ne')).toBe(String.raw`a\,b\;c\\d\ne`);
    const folded = foldLine('X'.repeat(160));
    expect(folded.split('\r\n ').map((l) => l.length)).toEqual([75, 74, 11]);
    // never splits a multi-byte character
    const emoji = foldLine('é'.repeat(100));
    for (const part of emoji.split('\r\n ')) expect(part).toMatch(/^é+$/);
  });

  it('fingerprint ignores export time but notices changes', () => {
    const moved = items.map((i) => ({ ...i, start: '2026-12-19T14:00:00.000Z' }));
    expect(fingerprint(items)).toBe(fingerprint([...items]));
    expect(fingerprint(moved)).not.toBe(fingerprint(items));
  });
});

describe('tasks and calendar API', () => {
  function app() {
    const { db, repos, now } = memoryRepos(NOW);
    let t = now;
    const a = buildApp({
      db,
      repos,
      dbPath: ':memory:',
      backupDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ptc-')),
      clock: () => t,
    });
    return { a, repos, advance: (ms: number) => (t = new Date(t.getTime() + ms)) };
  }

  it('creates, completes a recurring task, reopens and deletes', async () => {
    const { a, repos } = app();
    const bad = await a.inject({ method: 'POST', url: '/api/tasks', payload: { title: 'x' } });
    expect(bad.statusCode).toBe(400);
    const created = (
      await a.inject({
        method: 'POST',
        url: '/api/tasks',
        payload: {
          title: 'Weekly sphere texts',
          dueDate: '2026-12-16',
          recurrence: { freq: 'weekly', interval: 1 },
        },
      })
    ).json();
    expect(created.priority).toBe('normal');
    const done = (
      await a.inject({ method: 'POST', url: `/api/tasks/${created.id}/complete` })
    ).json();
    expect(done.done.status).toBe('done');
    expect(done.next.dueDate).toBe('2026-12-23');
    expect(repos.tasks.listAll()).toHaveLength(2);

    const re = (await a.inject({ method: 'POST', url: `/api/tasks/${created.id}/reopen` })).json();
    expect(re.status).toBe('open');
    expect(re.completedAt).toBeNull();

    const patched = (
      await a.inject({
        method: 'PATCH',
        url: `/api/tasks/${created.id}`,
        payload: { dueTime: '08:15', priority: 'high' },
      })
    ).json();
    expect(patched).toMatchObject({
      dueTime: '08:15',
      priority: 'high',
      title: 'Weekly sphere texts',
    });

    const del = await a.inject({ method: 'DELETE', url: `/api/tasks/${created.id}` });
    expect(del.statusCode).toBe(204);
    expect((await a.inject({ method: 'DELETE', url: `/api/tasks/${created.id}` })).statusCode).toBe(
      404,
    );
  });

  it('rejects a link to a contact that does not exist', async () => {
    const { a } = app();
    const r = await a.inject({
      method: 'POST',
      url: '/api/tasks',
      payload: { title: 'x', dueDate: '2026-12-16', contactId: 'nope' },
    });
    expect(r.statusCode).toBe(400);
  });

  it('exports an .ics, records the export, and notices later changes', async () => {
    const { a, advance } = app();
    await a.inject({
      method: 'POST',
      url: '/api/tasks',
      payload: { title: 'Open house prep', dueDate: '2026-12-19' },
    });
    let st = (await a.inject({ url: '/api/calendar/status' })).json();
    expect(st).toMatchObject({ lastExportAt: null, stale: true, upcoming: 1 });

    const file = await a.inject({ url: '/api/calendar.ics?days=14' });
    expect(file.headers['content-type']).toContain('text/calendar');
    expect(file.headers['content-disposition']).toContain('pipeline.ics');
    expect(file.body).toContain('SUMMARY:[Pipeline] Open house prep');

    st = (await a.inject({ url: '/api/calendar/status' })).json();
    expect(st).toMatchObject({ stale: false, changedSinceExport: false });

    await a.inject({
      method: 'POST',
      url: '/api/tasks',
      payload: { title: 'New thing', dueDate: '2026-12-20' },
    });
    st = (await a.inject({ url: '/api/calendar/status' })).json();
    expect(st.changedSinceExport).toBe(true);

    advance(4 * 86_400_000);
    st = (await a.inject({ url: '/api/calendar/status' })).json();
    expect(st.stale).toBe(true);
  });
});
