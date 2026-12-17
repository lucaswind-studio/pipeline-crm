// Domain types for Pipeline. Pure data; no runtime imports.

export const CONTACT_TYPES = ['expired', 'buyer', 'sphere'] as const;
export type ContactType = (typeof CONTACT_TYPES)[number];

export const MLS_STATUSES = [
  'Expired',
  'Canceled',
  'Active',
  'Pending',
  'Temporarily Off-Market',
  'Withdrawn Conditional',
  'Sold',
  'Unknown',
] as const;
export type MlsStatus = (typeof MLS_STATUSES)[number];

export const EXPIRED_STAGES = [
  'New',
  'Prep',
  'Attempting',
  'In Conversation',
  'Listing Appointment Set',
  'Listing Appointment Held',
  'Agreement Signed',
  'On Market',
  'Sold',
  'Long-Term Follow-Up',
  'Dead',
  'Do Not Contact',
] as const;
export const BUYER_STAGES = [
  'Lead',
  'In Conversation',
  'Showing',
  'Agreement Signed',
  'Under Contract',
  'Closed',
  'Lost',
] as const;
export const SPHERE_STAGES = ['Active Relationship', 'Needs Touch', 'Referral Received'] as const;

export type ExpiredStage = (typeof EXPIRED_STAGES)[number];
export type BuyerStage = (typeof BUYER_STAGES)[number];
export type SphereStage = (typeof SPHERE_STAGES)[number];
export type Stage = ExpiredStage | BuyerStage | SphereStage;

export const STAGES_BY_TYPE: Record<ContactType, readonly Stage[]> = {
  expired: EXPIRED_STAGES,
  buyer: BUYER_STAGES,
  sphere: SPHERE_STAGES,
};

export const SOURCES = [
  'Matrix Expired',
  'Matrix 2-4 Expired',
  'Open House',
  'Sphere',
  'Referral',
  'Other',
] as const;
export type Source = (typeof SOURCES)[number];

export type PhoneSource = 'skip_trace' | 'manual' | 'county';
export type SkipMatch = 'High' | 'Medium' | 'Low' | 'None';
export type SkipType = 'name' | 'address';

/** ISO 8601 instant, e.g. 2026-12-16T17:34:12.000Z */
export type IsoInstant = string;
/** Local calendar date, YYYY-MM-DD */
export type LocalDate = string;

export interface Phone {
  id: string;
  /** Normalized 10-digit US number, digits only. */
  number: string;
  label: string;
  source: PhoneSource;
  dncChecked: boolean;
  dncCheckedAt: IsoInstant | null;
  /** Derived from the internal do-not-call list on read; that list is the source of truth. */
  internalDnc: boolean;
  textConsent: boolean;
}

export interface Email {
  id: string;
  address: string;
  label: string;
}

export interface Address {
  street: string;
  city: string;
  state: string;
  zip: string;
}

export interface Contact {
  id: string;
  type: ContactType;
  tags: string[];
  archived: boolean;
  isDemo: boolean;

  firstName: string;
  lastName: string;
  phones: Phone[];
  emails: Email[];
  mailingAddress: Address | null;

  // Expired listing
  propertyAddress: string | null;
  city: string | null;
  zip: string | null;
  mlsNumber: string | null;
  mlsStatus: MlsStatus | null;
  mlsStatusCheckedAt: IsoInstant | null;
  statusDate: LocalDate | null;
  lastListPrice: number | null;
  dom: number | null;
  priceDropCount: number | null;
  listingAgent: string | null;
  listingOffice: string | null;

  // County / owner
  ownerOfRecord: string | null;
  ownerMailingAddress: string | null;
  isLLC: boolean;
  llcOfficers: string | null;
  lastSalePrice: number | null;
  lastSaleDate: LocalDate | null;
  homestead: boolean | null;
  floodOrEvacZone: string | null;
  permitsNote: string | null;

  // Skip trace
  skipOwnerName: string | null;
  skipMatch: SkipMatch | null;
  skipTracedAt: IsoInstant | null;
  skipType: SkipType | null;
  plannedCallBy: LocalDate | null;

  // Analysis
  trueValueLow: number | null;
  trueValueHigh: number | null;
  verdict: string | null;
  whyItFailed: string | null;
  valueAddAngle: string | null;
  opener: string | null;
  notes: string | null;

  // Outreach
  offLimitsReason: string | null;
  letterSentAt: IsoInstant | null;
  emailSentAt: IsoInstant | null;

  // Buyer
  agreementSigned: boolean;
  agreementSignedAt: IsoInstant | null;
  budgetMin: number | null;
  budgetMax: number | null;
  areas: string | null;
  timeline: string | null;

  // Sphere
  relationship: string | null;
  personalRelationship: string | null;
  desiredTouchCadenceDays: number | null;

  // Shared
  stage: Stage;
  source: Source | null;
  batchId: string | null;
  lastContactedAt: IsoInstant | null;
  nextFollowUpAt: IsoInstant | null;
  attemptCount: number;

  createdAt: IsoInstant;
  updatedAt: IsoInstant;
}

export const ACTIVITY_KINDS = [
  'dial',
  'conversation',
  'appointment_set',
  'listing_appointment_held',
  'open_house',
  'agreement_signed',
  'closing',
  'text_sent',
  'email_sent',
  'letter_sent',
  'skip_trace',
  'note',
] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export const OUTCOMES = [
  'no_answer',
  'voicemail',
  'wrong_number',
  'conversation',
  'not_interested',
  'appointment_set',
  'call_back_later',
  'relisted_elsewhere',
  'do_not_call',
] as const;
export type Outcome = (typeof OUTCOMES)[number];

export interface Activity {
  id: string;
  contactId: string | null;
  timestamp: IsoInstant;
  kind: ActivityKind;
  outcome: Outcome | null;
  notes: string | null;
}

export type TaskPriority = 'low' | 'normal' | 'high';
export type TaskStatus = 'open' | 'done';
export interface Recurrence {
  freq: 'daily' | 'weekdays' | 'weekly' | 'monthly';
  interval: number;
}

export interface Task {
  id: string;
  title: string;
  dueDate: LocalDate;
  dueTime: string | null; // HH:mm
  priority: TaskPriority;
  status: TaskStatus;
  contactId: string | null;
  recurrence: Recurrence | null;
  completedAt: IsoInstant | null;
  createdAt: IsoInstant;
}

export type DealSide = 'listing' | 'buyer';
export type DealStatus = 'pending' | 'closed' | 'fell_through';
export interface Deal {
  id: string;
  contactId: string | null;
  side: DealSide;
  salePrice: number;
  /** Percent, e.g. 2.5 */
  commissionPct: number;
  /** Percent, e.g. 50 */
  splitPct: number;
  status: DealStatus;
  closedDate: LocalDate | null;
  createdAt: IsoInstant;
}

export interface SkipLedgerEntry {
  id: string;
  contactId: string | null;
  date: LocalDate;
  searchType: SkipType;
  note: string | null;
}

export interface InternalDncEntry {
  number: string;
  reason: string | null;
  addedAt: IsoInstant;
}

export interface WeeklyTargets {
  liveConversations: number;
  listingAppointmentsHeld: number;
  openHouses: number;
  sphereCalls: number;
}

export interface SkipPacingRow {
  label: string;
  credits: number;
}

export type Theme = 'light' | 'dark';

export interface Settings {
  splitPct: number;
  defaultCommissionPct: number;
  planningSalePrice: number;
  yearlyGoal: number;
  goalYear: number;
  quarterlyTargets: [number, number, number, number];
  dailyDialMinimum: number;
  weeklyTargets: WeeklyTargets;
  skipGenieAllowance: number;
  /** Billing renewal day; the cycle restarts on this day-of-month (clamped to month length). */
  skipGenieRenewalDate: LocalDate;
  skipGeniePacing: SkipPacingRow[];
  timezone: string;
  cadenceMaxAttempts: number;
  cadenceWindowDays: number;
  calendarDefaultTime: string; // HH:mm
  calendarRangeDays: number;
  calendarIncludePhone: boolean;
  theme: Theme;
}

export interface AppStatus {
  lastBackupAt: IsoInstant | null;
  lastCalendarExportAt: IsoInstant | null;
  demoLoaded: boolean;
  contactCount: number;
  dbPath: string;
}

/** Lightweight row for lists (virtualized; can be thousands). */
export interface ContactSummary {
  id: string;
  type: ContactType;
  stage: Stage;
  firstName: string;
  lastName: string;
  ownerOfRecord: string | null;
  propertyAddress: string | null;
  city: string | null;
  primaryPhone: string | null;
  lastContactedAt: IsoInstant | null;
  nextFollowUpAt: IsoInstant | null;
  archived: boolean;
  offLimits: boolean;
  isDemo: boolean;
  tags: string[];
}

export interface ContactQuery {
  q?: string;
  type?: ContactType;
  stage?: string;
  archived?: boolean;
  tag?: string;
}

export interface DuplicateMatch {
  contactId: string;
  name: string;
  reason: 'address' | 'phone' | 'email';
}
