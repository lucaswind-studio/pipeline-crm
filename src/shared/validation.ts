import { z } from 'zod';
import type { Settings } from './types.ts';

const localDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm');
const money = z.number().finite().min(0);
const pct = z.number().finite().min(0).max(100);
const count = z.number().int().min(0);

export const settingsSchema = z.object({
  splitPct: pct,
  defaultCommissionPct: pct,
  planningSalePrice: money,
  yearlyGoal: money,
  goalYear: z.number().int().min(2000).max(2100),
  quarterlyTargets: z.tuple([money, money, money, money]),
  dailyDialMinimum: count,
  weeklyTargets: z.object({
    liveConversations: count,
    listingAppointmentsHeld: count,
    openHouses: count,
    sphereCalls: count,
  }),
  skipGenieAllowance: count,
  skipGenieRenewalDate: localDate,
  skipGeniePacing: z.array(z.object({ label: z.string().min(1).max(80), credits: count })).max(20),
  timezone: z.string().refine(isValidTimeZone, 'Unknown time zone'),
  cadenceMaxAttempts: z.number().int().min(1).max(50),
  cadenceWindowDays: z.number().int().min(1).max(365),
  calendarDefaultTime: hhmm,
  calendarRangeDays: z.number().int().min(1).max(365),
  calendarIncludePhone: z.boolean(),
  theme: z.enum(['light', 'dark']),
}) satisfies z.ZodType<Settings>;

export const settingsPatchSchema = settingsSchema.partial();

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
