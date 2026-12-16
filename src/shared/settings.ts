import type { Settings } from './types.ts';
import { DEFAULT_TIMEZONE } from './constants.ts';

export const DEFAULT_SETTINGS: Settings = {
  splitPct: 50,
  defaultCommissionPct: 2.5,
  planningSalePrice: 375_000,
  yearlyGoal: 100_000,
  goalYear: 2027,
  quarterlyTargets: [25_000, 25_000, 25_000, 25_000],
  dailyDialMinimum: 10,
  weeklyTargets: {
    liveConversations: 20,
    listingAppointmentsHeld: 1,
    openHouses: 1,
    sphereCalls: 10,
  },
  skipGenieAllowance: 100,
  skipGenieRenewalDate: '2026-12-16',
  skipGeniePacing: [
    { label: 'Today', credits: 20 },
    { label: 'Tomorrow', credits: 20 },
    { label: 'Each weekday after', credits: 3 },
    { label: 'First week of January (block)', credits: 25 },
    { label: 'Held in reserve', credits: 10 },
  ],
  timezone: DEFAULT_TIMEZONE,
  cadenceMaxAttempts: 6,
  cadenceWindowDays: 14,
  calendarDefaultTime: '09:00',
  calendarRangeDays: 30,
  calendarIncludePhone: false,
  theme: 'light',
};

/** Take-home per closing at the planning numbers. */
export function planningTakeHome(
  s: Pick<Settings, 'planningSalePrice' | 'defaultCommissionPct' | 'splitPct'>,
): number {
  return (s.planningSalePrice * s.defaultCommissionPct * s.splitPct) / 10_000;
}
