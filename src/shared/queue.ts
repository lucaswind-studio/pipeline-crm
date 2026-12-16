import type { Activity, Contact, Outcome } from './types.ts';
import { queueEligibility, type Clock } from './compliance.ts';
import { addDays, localDateOf } from './time.ts';
import { firstClearPhone } from './cadence.ts';

export type QueueMode = 'main' | 'sphere';

export type QueueBucket = 'overdue' | 'due_today' | 'new' | 'cadence' | 'sphere';

export const BUCKET_LABEL: Record<QueueBucket, string> = {
  overdue: 'Overdue follow-up',
  due_today: 'Call back today',
  new: 'New expired',
  cadence: 'Next attempt',
  sphere: 'Sphere touch due',
};

export interface QueueItem {
  contact: Contact;
  bucket: QueueBucket;
  lastOutcome: Outcome | null;
  lastOutcomeAt: string | null;
}

const BUCKET_ORDER: Record<QueueBucket, number> = {
  overdue: 0,
  due_today: 1,
  new: 2,
  cadence: 3,
  sphere: 4,
};

/**
 * Ranked call queue. Only contacts that pass the compliance gate and have a clear number appear.
 * Main: overdue follow-ups, then call-backs due today, then new expireds by most recent expiry,
 * then the rest by fewest attempts. Contacts scheduled for a later day wait until then.
 * Sphere: sphere contacts past their touch cadence, most overdue first.
 */
export function buildQueue(
  contacts: Contact[],
  lastDial: Map<string, Pick<Activity, 'outcome' | 'timestamp'>>,
  clk: Clock,
  mode: QueueMode,
): QueueItem[] {
  const today = localDateOf(clk.now, clk.timeZone);
  const items: (QueueItem & { sortA: string | number; sortB: string | number })[] = [];

  for (const c of contacts) {
    if (!queueEligibility(c, clk).eligible || !firstClearPhone(c)) continue;
    const last = lastDial.get(c.id);
    const base = {
      contact: c,
      lastOutcome: last?.outcome ?? null,
      lastOutcomeAt: last?.timestamp ?? null,
    };
    const due = c.nextFollowUpAt ? localDateOf(c.nextFollowUpAt, clk.timeZone) : null;

    if (mode === 'sphere') {
      if (c.type !== 'sphere') continue;
      if (due && due > today) continue;
      const cadence = c.desiredTouchCadenceDays ?? 30;
      const lastDate = c.lastContactedAt ? localDateOf(c.lastContactedAt, clk.timeZone) : null;
      const dueOn = lastDate ? addDays(lastDate, cadence) : '0000-00-00';
      if (dueOn > today && !(due && due <= today)) continue;
      items.push({ ...base, bucket: 'sphere', sortA: dueOn, sortB: c.lastName });
      continue;
    }

    if (due && due < today) {
      items.push({ ...base, bucket: 'overdue', sortA: c.nextFollowUpAt ?? '', sortB: '' });
    } else if (due && due === today) {
      items.push({ ...base, bucket: 'due_today', sortA: c.nextFollowUpAt ?? '', sortB: '' });
    } else if (due && due > today) {
      continue; // scheduled for a later day
    } else if (c.type !== 'expired') {
      continue; // buyers and sphere enter the main queue only through a due follow-up
    } else if (c.attemptCount === 0) {
      // Most recent expiry first: invert the date so ascending sort works.
      items.push({
        ...base,
        bucket: 'new',
        sortA: invert(c.statusDate ?? '0000-00-00'),
        sortB: c.createdAt,
      });
    } else {
      items.push({
        ...base,
        bucket: 'cadence',
        sortA: c.attemptCount,
        sortB: c.lastContactedAt ?? '',
      });
    }
  }

  return items
    .sort(
      (a, b) =>
        BUCKET_ORDER[a.bucket] - BUCKET_ORDER[b.bucket] ||
        cmp(a.sortA, b.sortA) ||
        cmp(a.sortB, b.sortB) ||
        a.contact.id.localeCompare(b.contact.id),
    )
    .map((x) => ({
      contact: x.contact,
      bucket: x.bucket,
      lastOutcome: x.lastOutcome,
      lastOutcomeAt: x.lastOutcomeAt,
    }));
}

function cmp(a: string | number, b: string | number): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Map YYYY-MM-DD to a string that sorts in reverse date order. */
function invert(date: string): string {
  return date.replace(/\d/g, (d) => String(9 - Number(d)));
}
