import type { Activity, Contact, IsoInstant, LocalDate, Settings, Task } from './types.ts';
import { addDays, localDateOf } from './time.ts';
import { firstClearPhone, zonedInstant } from './cadence.ts';
import { formatPhone } from './phone.ts';
import type { Clock } from './compliance.ts';

export const EVENT_MINUTES = 30;
export const TITLE_PREFIX = '[Pipeline]';

export type CalendarKind = 'task' | 'follow_up' | 'call_back' | 'appointment';

export interface CalendarItem {
  /** Stable across exports, so re-importing updates the event instead of duplicating it. */
  uid: string;
  kind: CalendarKind;
  start: IsoInstant;
  summary: string;
  description: string;
}

/** Stages where the next follow-up is only the next dial attempt; the call queue covers those. */
const CADENCE_STAGES = new Set(['New', 'Prep', 'Attempting']);
const CLOSED_STAGES = new Set(['Dead', 'Do Not Contact', 'Closed', 'Lost', 'Sold']);

/** Name only, never the property address: these events are stored in Google's cloud. */
function calendarName(c: Pick<Contact, 'firstName' | 'lastName' | 'ownerOfRecord'>): string {
  return `${c.firstName} ${c.lastName}`.trim() || c.ownerOfRecord || 'Unnamed contact';
}

const KIND_LABEL: Record<Exclude<CalendarKind, 'task'>, string> = {
  follow_up: 'Follow up',
  call_back: 'Call back',
  appointment: 'Appointment',
};

export interface CalendarRange {
  from: LocalDate;
  /** Exclusive. */
  to: LocalDate;
}

export function calendarRange(clk: Clock, days: number): CalendarRange {
  const from = localDateOf(clk.now, clk.timeZone);
  return { from, to: addDays(from, Math.max(1, Math.floor(days))) };
}

/**
 * Upcoming open tasks, follow-ups, call-backs and appointments in the range. Automatic cadence
 * retries (New, Prep, Attempting) are left out: with dozens of expireds they would flood the
 * calendar, and the call queue already ranks them.
 */
export function calendarItems(
  input: {
    tasks: Task[];
    contacts: Contact[];
    lastDial: Map<string, Pick<Activity, 'outcome'>>;
  },
  s: Pick<Settings, 'calendarDefaultTime' | 'calendarIncludePhone'>,
  clk: Clock,
  range: CalendarRange,
): CalendarItem[] {
  const tz = clk.timeZone;
  const byId = new Map(input.contacts.map((c) => [c.id, c]));
  const inRange = (iso: IsoInstant) => {
    const d = localDateOf(iso, tz);
    return d >= range.from && d < range.to;
  };
  const phoneLine = (c: Contact | undefined) => {
    if (!s.calendarIncludePhone || !c) return [];
    const p = firstClearPhone(c);
    return p ? [formatPhone(p.number)] : [];
  };
  const items: CalendarItem[] = [];

  for (const t of input.tasks) {
    if (t.status !== 'open') continue;
    const start = zonedInstant(t.dueDate, t.dueTime ?? s.calendarDefaultTime, tz);
    if (!inRange(start)) continue;
    const c = t.contactId ? byId.get(t.contactId) : undefined;
    items.push({
      uid: `task-${t.id}@pipeline.local`,
      kind: 'task',
      start,
      summary: `${TITLE_PREFIX} ${t.title}`,
      description: [c ? calendarName(c) : null, t.title, ...phoneLine(c)]
        .filter(Boolean)
        .join('\n'),
    });
  }

  for (const c of input.contacts) {
    if (c.archived || !c.nextFollowUpAt) continue;
    if (CADENCE_STAGES.has(c.stage) || CLOSED_STAGES.has(c.stage)) continue;
    if (!inRange(c.nextFollowUpAt)) continue;
    const last = input.lastDial.get(c.id)?.outcome ?? null;
    const kind: Exclude<CalendarKind, 'task'> =
      c.stage === 'Listing Appointment Set' || last === 'appointment_set'
        ? 'appointment'
        : last === 'call_back_later'
          ? 'call_back'
          : 'follow_up';
    const label =
      kind === 'appointment' && c.type === 'expired' ? 'Listing appointment' : KIND_LABEL[kind];
    const name = calendarName(c);
    items.push({
      uid: `contact-${c.id}@pipeline.local`,
      kind,
      start: c.nextFollowUpAt,
      summary: `${TITLE_PREFIX} ${label}: ${name}`,
      description: [name, label, ...phoneLine(c)].join('\n'),
    });
  }

  return items.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
}

/** Text escaping for TEXT values (RFC 5545 §3.3.11). */
export function escapeText(v: string): string {
  return v
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** Fold a content line at 75 octets (RFC 5545 §3.1) without splitting a UTF-8 character. */
export function foldLine(line: string): string {
  const enc = new TextEncoder();
  const out: string[] = [];
  let cur = '';
  let curBytes = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    const limit = out.length === 0 ? 75 : 74; // continuation lines start with a space
    if (curBytes + b > limit) {
      out.push(cur);
      cur = '';
      curBytes = 0;
    }
    cur += ch;
    curBytes += b;
  }
  out.push(cur);
  return out.join('\r\n ');
}

/** 2026-12-16T15:04:05.000Z -> 20261216T150405Z */
export function icsUtc(iso: IsoInstant): string {
  return new Date(iso)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
}

/**
 * The calendar file. Times are written in UTC (always valid, and Google shows them in the
 * calendar's own zone), so no VTIMEZONE block is needed. No VALARM: Google ignores imported
 * alarms; reminders come from the calendar's default notification instead.
 * SEQUENCE grows with each export so a re-import counts as an update.
 */
export function buildIcs(items: CalendarItem[], now: Date): string {
  const stamp = icsUtc(now.toISOString());
  const sequence = Math.max(0, Math.floor((now.getTime() - Date.UTC(2026, 0, 1)) / 60_000));
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Pipeline//Pipeline CRM//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Pipeline',
  ];
  for (const it of items) {
    const end = new Date(Date.parse(it.start) + EVENT_MINUTES * 60_000).toISOString();
    lines.push(
      'BEGIN:VEVENT',
      `UID:${it.uid}`,
      `DTSTAMP:${stamp}`,
      `SEQUENCE:${sequence}`,
      `DTSTART:${icsUtc(it.start)}`,
      `DTEND:${icsUtc(end)}`,
      `SUMMARY:${escapeText(it.summary)}`,
      `DESCRIPTION:${escapeText(it.description)}`,
      'STATUS:CONFIRMED',
      'TRANSP:OPAQUE',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}

/** Content fingerprint (ignores DTSTAMP/SEQUENCE) to tell whether items changed since export. */
export function fingerprint(items: CalendarItem[]): string {
  const s = items
    .map((i) => [i.uid, i.start, i.summary, i.description].join('\u0001'))
    .join('\u0002');
  // FNV-1a 32-bit, hex. Collisions only cause a missed "changed" banner, never data loss.
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
