import type { IsoInstant, LocalDate } from './types.ts';

const dayFormatters = new Map<string, Intl.DateTimeFormat>();

/** Creating an Intl formatter is slow; this runs per activity in stats, so cache one per zone. */
function dayFormatter(timeZone: string): Intl.DateTimeFormat {
  let f = dayFormatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    dayFormatters.set(timeZone, f);
  }
  return f;
}

/** Calendar date (YYYY-MM-DD) of an instant in the given IANA time zone. */
export function localDateOf(instant: Date | IsoInstant, timeZone: string): LocalDate {
  const d = typeof instant === 'string' ? new Date(instant) : instant;
  const parts = dayFormatter(timeZone).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Add whole days to a local date (calendar arithmetic, DST-safe). */
export function addDays(date: LocalDate, days: number): LocalDate {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return t.toISOString().slice(0, 10);
}

/** 0 = Sunday ... 6 = Saturday, for a local date. */
export function dayOfWeek(date: LocalDate): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function isWeekday(date: LocalDate): boolean {
  const dow = dayOfWeek(date);
  return dow !== 0 && dow !== 6;
}
