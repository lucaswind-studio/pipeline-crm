import type { Activity, ContactType, Deal, LocalDate, WeeklyTargets } from './types.ts';
import { addDays, dayOfWeek, isWeekday, localDateOf } from './time.ts';
import { LIVE_OUTCOMES } from './cadence.ts';

/** Monday of the week containing `date`. */
export function weekStart(date: LocalDate): LocalDate {
  return addDays(date, -((dayOfWeek(date) + 6) % 7));
}

export interface Streak {
  /** Consecutive qualifying weekdays up to today (today counts once it qualifies). */
  current: number;
  longest: number;
  todayDials: number;
  minimum: number;
  /** Today is a weekday and already meets the minimum. */
  todayMet: boolean;
  isWeekday: boolean;
}

/**
 * Weekdays with at least `minimum` dials. Weekends neither count nor break the streak. Today
 * doesn't break it while it's still in progress: until today qualifies, the streak is the run
 * that ended yesterday.
 */
export function streak(dialDates: LocalDate[], minimum: number, today: LocalDate): Streak {
  const counts = new Map<LocalDate, number>();
  for (const d of dialDates) counts.set(d, (counts.get(d) ?? 0) + 1);
  const met = (d: LocalDate) => (counts.get(d) ?? 0) >= Math.max(1, minimum);
  const todayDials = counts.get(today) ?? 0;
  const todayIsWeekday = isWeekday(today);
  const todayMet = todayIsWeekday && met(today);

  let current = 0;
  let d = todayMet ? today : addDays(today, -1);
  for (let guard = 0; guard < 5000; guard++) {
    if (!isWeekday(d)) {
      d = addDays(d, -1);
      continue;
    }
    if (!met(d)) break;
    current++;
    d = addDays(d, -1);
  }

  let longest = current;
  const sorted = [...counts.keys()].filter((x) => x <= today).sort();
  if (sorted.length > 0) {
    let run = 0;
    for (let x = sorted[0] as LocalDate; x <= today; x = addDays(x, 1)) {
      if (!isWeekday(x)) continue;
      if (met(x)) {
        run++;
        longest = Math.max(longest, run);
      } else if (x !== today) {
        run = 0;
      }
    }
  }
  return {
    current,
    longest,
    todayDials,
    minimum,
    todayMet,
    isWeekday: todayIsWeekday,
  };
}

export interface Counts {
  dials: number;
  conversations: number;
  appointmentsSet: number;
  appointmentsHeld: number;
  openHouses: number;
  agreements: number;
  closings: number;
  sphereCalls: number;
}

const LIVE = new Set<string>(LIVE_OUTCOMES);

/**
 * Activity counts for a period. Closings come from deals that are closed now (by closed date),
 * not from the Closing entries in the log: a deal moved back to pending drops out, while the
 * timeline keeps its history.
 */
export function countPeriod(
  activities: Pick<Activity, 'kind' | 'outcome' | 'contactId' | 'timestamp'>[],
  deals: Pick<Deal, 'status' | 'closedDate'>[],
  types: Map<string, ContactType>,
  from: LocalDate,
  toInclusive: LocalDate,
  timeZone: string,
): Counts {
  const c: Counts = {
    dials: 0,
    conversations: 0,
    appointmentsSet: 0,
    appointmentsHeld: 0,
    openHouses: 0,
    agreements: 0,
    closings: 0,
    sphereCalls: 0,
  };
  for (const a of activities) {
    const day = localDateOf(a.timestamp, timeZone);
    if (day < from || day > toInclusive) continue;
    switch (a.kind) {
      case 'dial':
        c.dials++;
        if (a.outcome && LIVE.has(a.outcome)) c.conversations++;
        if (a.contactId && types.get(a.contactId) === 'sphere') c.sphereCalls++;
        break;
      case 'conversation':
        c.conversations++;
        break;
      case 'appointment_set':
        c.appointmentsSet++;
        break;
      case 'listing_appointment_held':
        c.appointmentsHeld++;
        break;
      case 'open_house':
        c.openHouses++;
        break;
      case 'agreement_signed':
        c.agreements++;
        break;
      default:
        break;
    }
  }
  c.closings = deals.filter(
    (d) =>
      d.status === 'closed' && d.closedDate && d.closedDate >= from && d.closedDate <= toInclusive,
  ).length;
  return c;
}

export interface ScoreRow {
  key: keyof WeeklyTargets;
  label: string;
  value: number;
  target: number;
}

export function scoreboard(c: Counts, t: WeeklyTargets): ScoreRow[] {
  return [
    {
      key: 'liveConversations',
      label: 'Live conversations',
      value: c.conversations,
      target: t.liveConversations,
    },
    {
      key: 'listingAppointmentsHeld',
      label: 'Listing appointments held',
      value: c.appointmentsHeld,
      target: t.listingAppointmentsHeld,
    },
    { key: 'openHouses', label: 'Open houses', value: c.openHouses, target: t.openHouses },
    { key: 'sphereCalls', label: 'Sphere calls', value: c.sphereCalls, target: t.sphereCalls },
  ];
}

export interface FunnelStep {
  label: string;
  value: number;
  /** Share of the previous step, 0–1+, or null for the first step or when the previous is 0. */
  rate: number | null;
  weakest: boolean;
}

/** dials → conversations → appointments set → agreements → closings. */
export function funnel(c: Counts): FunnelStep[] {
  const raw: [string, number][] = [
    ['Dials', c.dials],
    ['Conversations', c.conversations],
    ['Appointments set', c.appointmentsSet],
    ['Agreements signed', c.agreements],
    ['Closings', c.closings],
  ];
  const steps: FunnelStep[] = raw.map(([label, value], i) => {
    const prev = i > 0 ? (raw[i - 1] as [string, number])[1] : 0;
    return { label, value, rate: i > 0 && prev > 0 ? value / prev : null, weakest: false };
  });
  // Weakest = lowest conversion among steps that have a rate. Ties go to the earliest step.
  let weakest = -1;
  steps.forEach((s, i) => {
    if (s.rate === null) return;
    const w = weakest >= 0 ? steps[weakest]?.rate : undefined;
    if (weakest < 0 || (w !== undefined && w !== null && s.rate < w)) weakest = i;
  });
  const w = steps[weakest];
  if (w) w.weakest = true;
  return steps;
}
