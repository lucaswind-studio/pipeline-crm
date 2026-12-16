import type { Contact, LocalDate, MlsStatus, Phone } from './types.ts';
import { addDays, localDateOf } from './time.ts';

// The compliance gate. Pure functions: pass in `now` and the time zone, so the midnight
// rollover is exact and testable. Nothing here gives legal advice; it enforces your process.

export const SOLICITABLE: readonly MlsStatus[] = ['Expired', 'Canceled'];
export const REPRESENTED: readonly MlsStatus[] = [
  'Active',
  'Pending',
  'Temporarily Off-Market',
  'Withdrawn Conditional',
];

/** Expired stages that are worked from the call queue. Clients, dead and DNC are not. */
export const CALLABLE_EXPIRED_STAGES = [
  'New',
  'Prep',
  'Attempting',
  'In Conversation',
  'Long-Term Follow-Up',
] as const;

export interface Clock {
  now: Date;
  timeZone: string;
}

const today = (clk: Clock): LocalDate => localDateOf(clk.now, clk.timeZone);

/** Checked on today's local date. Goes stale at local midnight. */
export function mlsCheckedToday(c: Pick<Contact, 'mlsStatusCheckedAt'>, clk: Clock): boolean {
  return (
    c.mlsStatusCheckedAt !== null && localDateOf(c.mlsStatusCheckedAt, clk.timeZone) === today(clk)
  );
}

/** Step 1 passes only when checked today AND the status is Expired or Canceled. */
export function mlsVerifiedToday(
  c: Pick<Contact, 'mlsStatusCheckedAt' | 'mlsStatus'>,
  clk: Clock,
): boolean {
  return mlsCheckedToday(c, clk) && c.mlsStatus !== null && SOLICITABLE.includes(c.mlsStatus);
}

export function isRepresented(status: MlsStatus | null): boolean {
  return status !== null && REPRESENTED.includes(status);
}

/** A number you may dial: not on your internal do-not-call list. */
export const canCall = (p: Pick<Phone, 'internalDnc'>): boolean => !p.internalDnc;

/** A number you may text: not internal-DNC AND has text consent. DNC clearance is never consent. */
export const canText = (p: Pick<Phone, 'internalDnc' | 'textConsent'>): boolean =>
  !p.internalDnc && p.textConsent;

export const callablePhones = (c: Pick<Contact, 'phones'>): Phone[] => c.phones.filter(canCall);

/** Skip tracing is allowed only for owners you'll call within two days (today through +2). */
export function skipTraceWindowOpen(c: Pick<Contact, 'plannedCallBy'>, clk: Clock): boolean {
  if (!c.plannedCallBy) return false;
  const t = today(clk);
  return c.plannedCallBy >= t && c.plannedCallBy <= addDays(t, 2);
}

// ---------------------------------------------------------------------------------------------
// Prep checklist
// ---------------------------------------------------------------------------------------------

export type StepState = 'done' | 'todo' | 'blocked' | 'na' | 'warn';
export type StepId = 'mls' | 'owner' | 'llc' | 'skip' | 'dnc';

export interface PrepStep {
  id: StepId;
  title: string;
  state: StepState;
  detail: string;
}

export function prepChecklist(c: Contact, clk: Clock): PrepStep[] {
  const checkedToday = mlsCheckedToday(c, clk);
  let mls: PrepStep;
  if (checkedToday && c.mlsStatus && SOLICITABLE.includes(c.mlsStatus)) {
    mls = {
      id: 'mls',
      title: 'MLS status verified today',
      state: 'done',
      detail: `${c.mlsStatus}, checked today`,
    };
  } else if (checkedToday && isRepresented(c.mlsStatus)) {
    mls = {
      id: 'mls',
      title: 'MLS status verified today',
      state: 'blocked',
      detail: `${c.mlsStatus}: Represented — do not solicit`,
    };
  } else if (checkedToday && c.mlsStatus === 'Sold') {
    mls = {
      id: 'mls',
      title: 'MLS status verified today',
      state: 'blocked',
      detail: 'Sold: do not solicit as an expired',
    };
  } else {
    mls = {
      id: 'mls',
      title: 'MLS status verified today',
      state: 'todo',
      detail: c.mlsStatusCheckedAt
        ? `Last checked ${localDateOf(c.mlsStatusCheckedAt, clk.timeZone)} (${c.mlsStatus ?? 'unknown'}). Re-check in Matrix today.`
        : 'Not checked yet. Check the status in Matrix today.',
    };
  }

  const owner: PrepStep = c.ownerOfRecord
    ? { id: 'owner', title: 'Owner of record entered', state: 'done', detail: c.ownerOfRecord }
    : {
        id: 'owner',
        title: 'Owner of record entered',
        state: 'todo',
        detail: 'Look up the owner on PCPAO.',
      };

  const llc: PrepStep = !c.isLLC
    ? { id: 'llc', title: 'LLC officers entered', state: 'na', detail: 'Not an LLC owner' }
    : c.llcOfficers
      ? { id: 'llc', title: 'LLC officers entered', state: 'done', detail: c.llcOfficers }
      : {
          id: 'llc',
          title: 'LLC officers entered',
          state: 'todo',
          detail: 'Find the officers on Sunbiz.',
        };

  let skip: PrepStep;
  if (c.skipTracedAt) {
    const by = c.skipType === 'address' ? 'by address (your process is by name)' : 'by name';
    skip = {
      id: 'skip',
      title: 'Skip traced by name',
      state: c.skipType === 'address' ? 'warn' : 'done',
      detail: `Done ${localDateOf(c.skipTracedAt, clk.timeZone)} ${by}${c.skipMatch ? `, ${c.skipMatch} match` : ''}`,
    };
  } else if (skipTraceWindowOpen(c, clk)) {
    skip = {
      id: 'skip',
      title: 'Skip traced by name',
      state: 'todo',
      detail: `Planned call by ${c.plannedCallBy}. Search Skip Genie by owner name.`,
    };
  } else {
    skip = {
      id: 'skip',
      title: 'Skip traced by name',
      state: 'blocked',
      detail: c.plannedCallBy
        ? `Planned call by ${c.plannedCallBy} is not within 2 days. Hold the credit until then.`
        : 'Set a planned call date first. Only skip owners you will call within 2 days.',
    };
  }

  const callable = callablePhones(c);
  const unchecked = callable.filter((p) => !p.dncChecked).length;
  const dnc: PrepStep =
    callable.length === 0
      ? {
          id: 'dnc',
          title: 'DNC checked (advisory)',
          state: 'na',
          detail: 'No callable numbers yet',
        }
      : unchecked === 0
        ? {
            id: 'dnc',
            title: 'DNC checked (advisory)',
            state: 'done',
            detail: 'Every number ticked',
          }
        : {
            id: 'dnc',
            title: 'DNC checked (advisory)',
            state: 'warn',
            detail: `${unchecked} of ${callable.length} ${callable.length === 1 ? 'number' : 'numbers'} not ticked. Scrub outside the app. Doesn't block the queue.`,
          };

  return [mls, owner, llc, skip, dnc];
}

// ---------------------------------------------------------------------------------------------
// Queue gate
// ---------------------------------------------------------------------------------------------

export type BlockCode =
  | 'archived'
  | 'do_not_contact'
  | 'off_limits'
  | 'stage'
  | 'mls_not_verified'
  | 'represented'
  | 'sold'
  | 'no_owner'
  | 'no_llc_officers'
  | 'no_callable_phone';

export interface BlockReason {
  code: BlockCode;
  label: string;
  /** What fixes it, shown on the badge. */
  fix: string;
}

export interface Eligibility {
  eligible: boolean;
  reasons: BlockReason[];
}

/**
 * Whether a contact may enter the call queue right now. Ranking and cadence are applied later;
 * this is only the hard gate.
 */
export function queueEligibility(c: Contact, clk: Clock): Eligibility {
  const reasons: BlockReason[] = [];
  const add = (code: BlockCode, label: string, fix: string) => reasons.push({ code, label, fix });

  if (c.archived) add('archived', 'Archived', 'Restore from archive');
  if (c.stage === 'Do Not Contact') add('do_not_contact', 'Do Not Contact', 'Change the stage');
  if (c.offLimitsReason)
    add('off_limits', `Off-limits: ${c.offLimitsReason}`, 'Clear the off-limits reason');

  if (c.type === 'expired') {
    if (
      c.stage !== 'Do Not Contact' &&
      !(CALLABLE_EXPIRED_STAGES as readonly string[]).includes(c.stage)
    ) {
      add('stage', `Stage: ${c.stage}`, 'Not worked from the expired queue');
    }
    const checked = mlsCheckedToday(c, clk);
    if (checked && isRepresented(c.mlsStatus)) {
      add('represented', `${c.mlsStatus}: Represented — do not solicit`, 'Set a follow-up instead');
    } else if (checked && c.mlsStatus === 'Sold') {
      add('sold', 'Sold', 'Archive or move to Dead');
    } else if (!mlsVerifiedToday(c, clk)) {
      add('mls_not_verified', 'MLS not verified today', 'Verify in Matrix');
    }
    if (!c.ownerOfRecord) add('no_owner', 'No owner of record', 'Look up on PCPAO');
    if (c.isLLC && !c.llcOfficers)
      add('no_llc_officers', 'LLC officers missing', 'Look up on Sunbiz');
  }

  if (callablePhones(c).length === 0) {
    add(
      'no_callable_phone',
      c.phones.length ? 'Every number is on your do-not-call list' : 'No phone number',
      c.phones.length ? 'No fix: these numbers stay blocked' : 'Skip trace or add a number',
    );
  }

  return { eligible: reasons.length === 0, reasons };
}

/** Six months after a local date, clamped to the month's end. Used when an owner re-lists. */
export function sixMonthsFrom(date: LocalDate): LocalDate {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const target = new Date(Date.UTC(y, m - 1 + 6, 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}
