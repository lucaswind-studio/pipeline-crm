import { z } from 'zod';
import {
  ACTIVITY_KINDS,
  CONTACT_TYPES,
  MLS_STATUSES,
  OUTCOMES,
  SOURCES,
  STAGES_BY_TYPE,
  type ContactType,
  type Settings,
} from './types.ts';
import { normalizePhone } from './phone.ts';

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

// ---- Contacts ----

const str = z.string().trim().max(5000);
const optStr = str.nullable().optional();
const optNum = z.number().finite().nullable().optional();
const optDate = localDate.nullable().optional();
const optInstant = z.iso.datetime({ offset: true }).nullable().optional();

export const phoneInputSchema = z.object({
  id: z.string().optional(),
  number: z.string().transform((v, ctx) => {
    const n = normalizePhone(v);
    if (!n) {
      ctx.addIssue({ code: 'custom', message: `"${v}" is not a 10-digit US phone number` });
      return z.NEVER;
    }
    return n;
  }),
  label: z.string().trim().max(40).optional(),
  source: z.enum(['skip_trace', 'manual', 'county']).optional(),
  dncChecked: z.boolean().optional(),
  dncCheckedAt: optInstant,
  textConsent: z.boolean().optional(),
});

export const emailInputSchema = z.object({
  id: z.string().optional(),
  address: z.email(),
  label: z.string().trim().max(40).optional(),
});

const addressSchema = z.object({ street: str, city: str, state: str, zip: str });

const contactFields = {
  tags: z.array(z.string().trim().min(1).max(40)).max(50).optional(),
  archived: z.boolean().optional(),
  firstName: str.max(100).optional(),
  lastName: str.max(100).optional(),
  phones: z.array(phoneInputSchema).max(20).optional(),
  emails: z.array(emailInputSchema).max(20).optional(),
  mailingAddress: addressSchema.nullable().optional(),
  propertyAddress: optStr,
  city: optStr,
  zip: optStr,
  mlsNumber: optStr,
  mlsStatus: z.enum(MLS_STATUSES).nullable().optional(),
  mlsStatusCheckedAt: optInstant,
  statusDate: optDate,
  lastListPrice: optNum,
  dom: optNum,
  priceDropCount: optNum,
  listingAgent: optStr,
  listingOffice: optStr,
  ownerOfRecord: optStr,
  ownerMailingAddress: optStr,
  isLLC: z.boolean().optional(),
  llcOfficers: optStr,
  lastSalePrice: optNum,
  lastSaleDate: optDate,
  homestead: z.boolean().nullable().optional(),
  floodOrEvacZone: optStr,
  permitsNote: optStr,
  skipOwnerName: optStr,
  skipMatch: z.enum(['High', 'Medium', 'Low', 'None']).nullable().optional(),
  skipTracedAt: optInstant,
  skipType: z.enum(['name', 'address']).nullable().optional(),
  plannedCallBy: optDate,
  trueValueLow: optNum,
  trueValueHigh: optNum,
  verdict: optStr,
  whyItFailed: optStr,
  valueAddAngle: optStr,
  opener: optStr,
  notes: optStr,
  offLimitsReason: optStr,
  letterSentAt: optInstant,
  emailSentAt: optInstant,
  agreementSigned: z.boolean().optional(),
  agreementSignedAt: optInstant,
  budgetMin: optNum,
  budgetMax: optNum,
  areas: optStr,
  timeline: optStr,
  relationship: optStr,
  personalRelationship: optStr,
  desiredTouchCadenceDays: z.number().int().min(1).max(3650).nullable().optional(),
  stage: z.string().optional(),
  source: z.enum(SOURCES).nullable().optional(),
  batchId: optStr,
  nextFollowUpAt: optInstant,
};

/** Empty strings from forms become null so "cleared" fields are stored as unknown. */
function blankToNull(v: unknown): unknown {
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    return Object.fromEntries(
      Object.entries(v).map(([k, x]) => [
        k,
        typeof x === 'string' && x.trim() === '' && k !== 'firstName' && k !== 'lastName'
          ? null
          : x,
      ]),
    );
  }
  return v;
}

export const contactCreateSchema = z.preprocess(
  blankToNull,
  z.object({ type: z.enum(CONTACT_TYPES), ...contactFields }).strict(),
);
export const contactPatchSchema = z.preprocess(
  blankToNull,
  z.object({ type: z.enum(CONTACT_TYPES).optional(), ...contactFields }).strict(),
);

export function isStageValid(type: ContactType, stage: string): boolean {
  return (STAGES_BY_TYPE[type] as readonly string[]).includes(stage);
}

export const quickAddSchema = z
  .object({
    name: z.string().trim().min(1, 'Enter a name').max(200),
    phone: z.string().trim().max(40).optional(),
    type: z.enum(CONTACT_TYPES),
    note: z.string().trim().max(2000).optional(),
  })
  .strict();

export const activityInputSchema = z
  .object({
    contactId: z.string().nullable(),
    kind: z.enum(ACTIVITY_KINDS),
    outcome: z.enum(OUTCOMES).nullable().optional(),
    notes: z.string().trim().max(5000).nullable().optional(),
    timestamp: z.iso.datetime({ offset: true }).optional(),
  })
  .strict();

const recurrenceSchema = z
  .object({
    freq: z.enum(['daily', 'weekdays', 'weekly', 'monthly']),
    interval: z.number().int().min(1).max(365),
  })
  .strict();

const taskFields = {
  title: z.string().trim().min(1, 'Enter a title').max(300),
  dueDate: localDate,
  dueTime: hhmm.nullable().optional(),
  priority: z.enum(['low', 'normal', 'high']).optional(),
  contactId: z.string().nullable().optional(),
  recurrence: recurrenceSchema.nullable().optional(),
};

export const taskCreateSchema = z.preprocess(blankToNull, z.object(taskFields).strict());
export const taskPatchSchema = z.preprocess(
  blankToNull,
  z
    .object({
      title: taskFields.title.optional(),
      dueDate: localDate.optional(),
      dueTime: taskFields.dueTime,
      priority: taskFields.priority,
      contactId: taskFields.contactId,
      recurrence: taskFields.recurrence,
    })
    .strict(),
);

const dealPct = z.number().min(0).max(100);
const dealFields = {
  contactId: z.string().nullable().optional(),
  side: z.enum(['listing', 'buyer']),
  salePrice: z.number().positive('Enter the sale price').max(100_000_000),
  commissionPct: dealPct.optional(),
  splitPct: dealPct.optional(),
  status: z.enum(['pending', 'closed', 'fell_through']).optional(),
  closedDate: localDate.nullable().optional(),
};
export const dealCreateSchema = z.preprocess(blankToNull, z.object(dealFields).strict());
export const dealPatchSchema = z.preprocess(
  blankToNull,
  z
    .object({
      ...dealFields,
      side: dealFields.side.optional(),
      salePrice: dealFields.salePrice.optional(),
    })
    .strict(),
);
