import type {
  Activity,
  Contact,
  IsoInstant,
  LocalDate,
  Outcome,
  Phone,
  Settings,
  Stage,
} from './types.ts';
import type { ContactPatch } from './contact.ts';
import { addDays, localDateOf } from './time.ts';
import { sixMonthsFrom, type Clock } from './compliance.ts';

/** Outcomes where you actually spoke with the person. Used by stats and cadence. */
export const LIVE_OUTCOMES: readonly Outcome[] = [
  'conversation',
  'not_interested',
  'appointment_set',
  'call_back_later',
  'relisted_elsewhere',
  'do_not_call',
];

export const NO_CONNECT_OUTCOMES: readonly Outcome[] = ['no_answer', 'voicemail', 'wrong_number'];

export const WRONG_NUMBER_LABEL = 'Wrong number';

export interface OutcomeInput {
  outcome: Outcome;
  /** The number dialed. Defaults to the first clear number. */
  phoneId?: string | null;
  note?: string | null;
  /** Required for call_back_later. */
  callbackAt?: IsoInstant | null;
  /** Optional for appointment_set: when the appointment is. */
  appointmentAt?: IsoInstant | null;
}

export interface OutcomeEffect {
  patch: ContactPatch;
  activities: Omit<Activity, 'id'>[];
  /** Numbers to add to the internal do-not-call list. */
  blockNumbers: string[];
  celebrate: boolean;
}

/**
 * Convert a local date + "HH:mm" in a time zone to a UTC instant. Iterates on the zone offset,
 * so it is correct on DST transition days.
 */
const minuteFormatters = new Map<string, Intl.DateTimeFormat>();
function minuteFormatter(timeZone: string): Intl.DateTimeFormat {
  let f = minuteFormatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
    minuteFormatters.set(timeZone, f);
  }
  return f;
}

export function zonedInstant(date: LocalDate, hhmm: string, timeZone: string): IsoInstant {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const [hh, mm] = hhmm.split(':').map(Number) as [number, number];
  const wanted = Date.UTC(y, m - 1, d, hh, mm);
  let t = wanted;
  for (let i = 0; i < 3; i++) {
    const parts = minuteFormatter(timeZone).formatToParts(new Date(t));
    const g = (k: string) => Number(parts.find((p) => p.type === k)?.value);
    const shown = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'));
    t += wanted - shown;
  }
  return new Date(t).toISOString();
}

/** Days between attempts so maxAttempts fit in the window: 6 tries / 14 days -> every 2 days. */
export function attemptSpacingDays(
  s: Pick<Settings, 'cadenceMaxAttempts' | 'cadenceWindowDays'>,
): number {
  return Math.max(1, Math.floor(s.cadenceWindowDays / s.cadenceMaxAttempts));
}

/** First number you may dial, skipping internal-DNC and numbers marked wrong. */
export function firstClearPhone(c: Pick<Contact, 'phones'>): Phone | null {
  const callable = c.phones.filter((p) => !p.internalDnc);
  return callable.find((p) => p.label !== WRONG_NUMBER_LABEL) ?? null;
}

export function applyOutcome(
  c: Contact,
  input: OutcomeInput,
  clk: Clock,
  s: Pick<Settings, 'cadenceMaxAttempts' | 'cadenceWindowDays' | 'calendarDefaultTime'>,
): OutcomeEffect {
  const now = clk.now.toISOString();
  const today = localDateOf(clk.now, clk.timeZone);
  const at = (days: number) =>
    zonedInstant(addDays(today, days), s.calendarDefaultTime, clk.timeZone);
  const { outcome } = input;

  const phone = c.phones.find((p) => p.id === input.phoneId) ?? firstClearPhone(c);
  if (phone?.internalDnc) throw new Error('That number is on your do-not-call list');

  const attempts = c.attemptCount + 1;
  const patch: ContactPatch = { attemptCount: attempts, lastContactedAt: now };
  const activities: Omit<Activity, 'id'>[] = [
    { contactId: c.id, timestamp: now, kind: 'dial', outcome, notes: input.note?.trim() || null },
  ];
  const blockNumbers: string[] = [];
  let celebrate = false;
  // A call with someone whose listing is signed, live or sold never drags the contact back down.
  const pastAppointment = ['Agreement Signed', 'On Market', 'Sold'].includes(c.stage);
  const stage = (expired: Stage, buyer?: Stage, sphere?: Stage) => {
    const next = c.type === 'expired' ? expired : c.type === 'buyer' ? buyer : sphere;
    if (c.type === 'expired' && pastAppointment && expired !== 'Long-Term Follow-Up') return;
    if (next && next !== c.stage) patch.stage = next;
  };
  const hadConversation = c.stage === 'In Conversation' || LIVE_OUTCOMES.includes(outcome);

  switch (outcome) {
    case 'no_answer':
    case 'voicemail':
    case 'wrong_number': {
      if (outcome === 'wrong_number' && phone) {
        patch.phones = c.phones.map((p) =>
          p.id === phone.id ? { ...p, label: WRONG_NUMBER_LABEL } : p,
        );
      }
      if (c.type === 'expired') {
        if (attempts >= s.cadenceMaxAttempts && !hadConversation) {
          // Cadence finished with no conversation: park for 90 days.
          patch.stage = 'Long-Term Follow-Up';
          patch.nextFollowUpAt = at(90);
        } else {
          if (c.stage === 'New' || c.stage === 'Prep') patch.stage = 'Attempting';
          patch.nextFollowUpAt = at(attemptSpacingDays(s));
        }
      } else {
        patch.nextFollowUpAt = at(attemptSpacingDays(s));
      }
      break;
    }
    case 'conversation':
      stage('In Conversation', 'In Conversation');
      patch.nextFollowUpAt = at(attemptSpacingDays(s));
      break;
    case 'call_back_later': {
      if (!input.callbackAt) throw new Error('Pick a date to call back');
      stage('In Conversation', 'In Conversation');
      patch.nextFollowUpAt = input.callbackAt;
      break;
    }
    case 'appointment_set':
      stage('Listing Appointment Set', 'Showing');
      patch.nextFollowUpAt = input.appointmentAt ?? null;
      activities.push({
        contactId: c.id,
        timestamp: now,
        kind: 'appointment_set',
        outcome,
        notes: null,
      });
      celebrate = true;
      break;
    case 'not_interested':
      stage('Long-Term Follow-Up', 'Lost');
      patch.nextFollowUpAt = c.type === 'expired' ? at(90) : null;
      break;
    case 'relisted_elsewhere':
      // They're represented again: block, and come back in six months.
      stage('Long-Term Follow-Up');
      patch.mlsStatus = 'Active';
      patch.mlsStatusCheckedAt = now;
      patch.nextFollowUpAt = zonedInstant(
        sixMonthsFrom(today),
        s.calendarDefaultTime,
        clk.timeZone,
      );
      break;
    case 'do_not_call':
      // The person asked not to be called: every number of theirs is blocked for good.
      patch.stage = c.type === 'expired' ? 'Do Not Contact' : c.stage;
      patch.nextFollowUpAt = null;
      for (const p of c.phones) if (!p.internalDnc) blockNumbers.push(p.number);
      break;
  }
  return { patch, activities, blockNumbers, celebrate };
}
