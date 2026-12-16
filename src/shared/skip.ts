import type { LocalDate, Settings, SkipLedgerEntry } from './types.ts';

export interface SkipCycle {
  start: LocalDate;
  /** Last day of the cycle (inclusive). */
  end: LocalDate;
}

function clampDay(y: number, m0: number, day: number): LocalDate {
  const last = new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m0, Math.min(day, last))).toISOString().slice(0, 10);
}

/**
 * The billing cycle containing `today`. Cycles restart on the renewal date's day of month
 * (clamped to short months: a renewal on the 31st renews Feb 28/29), not on the 1st.
 */
export function skipCycle(renewalDate: LocalDate, today: LocalDate): SkipCycle {
  const renewDay = Number(renewalDate.slice(8, 10));
  const [y, m] = today.split('-').map(Number) as [number, number];
  let start = clampDay(y, m - 1, renewDay);
  if (start > today) start = clampDay(y, m - 2, renewDay);
  const [sy, sm] = start.split('-').map(Number) as [number, number];
  const nextStart = clampDay(sy, sm, renewDay);
  const end = new Date(Date.parse(`${nextStart}T00:00:00Z`) - 86_400_000)
    .toISOString()
    .slice(0, 10);
  return { start, end };
}

export interface SkipStatus {
  cycle: SkipCycle;
  allowance: number;
  used: number;
  remaining: number;
  usedToday: number;
  /** True from 90% of the allowance (90 of 100). */
  warn: boolean;
}

export function skipStatus(
  entries: Pick<SkipLedgerEntry, 'date'>[],
  s: Pick<Settings, 'skipGenieAllowance' | 'skipGenieRenewalDate'>,
  today: LocalDate,
): SkipStatus {
  const cycle = skipCycle(s.skipGenieRenewalDate, today);
  const used = entries.filter((e) => e.date >= cycle.start && e.date <= cycle.end).length;
  return {
    cycle,
    allowance: s.skipGenieAllowance,
    used,
    remaining: Math.max(0, s.skipGenieAllowance - used),
    usedToday: entries.filter((e) => e.date === today).length,
    warn: used >= Math.ceil(s.skipGenieAllowance * 0.9),
  };
}
