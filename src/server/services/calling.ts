import type { Repositories } from '../repos/types.ts';
import { OUTCOMES, type Contact, type Outcome } from '../../shared/types.ts';
import { applyOutcome } from '../../shared/cadence.ts';
import { buildQueue, type QueueItem, type QueueMode } from '../../shared/queue.ts';
import { skipStatus, type SkipStatus } from '../../shared/skip.ts';
import { localDateOf } from '../../shared/time.ts';
import { newId } from '../../shared/id.ts';
import type { Clock } from '../../shared/compliance.ts';
import { HttpError } from './contacts.ts';

export interface OutcomeResult {
  contact: Contact;
  celebrate: boolean;
  blocked: string[];
}

export function createCallingService(repos: Repositories, clock: () => Date) {
  const ctx = () => {
    const settings = repos.settings.get();
    const clk: Clock = { now: clock(), timeZone: settings.timezone };
    return { settings, clk };
  };

  return {
    queue(mode: QueueMode): { items: QueueItem[] } {
      const { clk } = ctx();
      const contacts = repos.contacts.listAll().filter((c) => !c.archived);
      return { items: buildQueue(contacts, repos.activities.lastDials(), clk, mode) };
    },

    logOutcome(id: string, body: unknown): OutcomeResult {
      const b = (body ?? {}) as Record<string, unknown>;
      if (!(OUTCOMES as readonly string[]).includes(String(b.outcome))) {
        throw new HttpError(400, `Unknown outcome "${String(b.outcome)}"`);
      }
      const c = repos.contacts.get(id);
      if (!c) throw new HttpError(404, 'Contact not found');
      const { settings, clk } = ctx();
      const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
      const iso = (v: unknown) => {
        const s = str(v);
        if (s && Number.isNaN(Date.parse(s))) throw new HttpError(400, `"${s}" is not a date`);
        return s ? new Date(s).toISOString() : null;
      };
      let effect;
      try {
        effect = applyOutcome(
          c,
          {
            outcome: b.outcome as Outcome,
            phoneId: str(b.phoneId),
            note: str(b.note),
            callbackAt: iso(b.callbackAt),
            appointmentAt: iso(b.appointmentAt),
          },
          clk,
          settings,
        );
      } catch (e) {
        throw new HttpError(400, e instanceof Error ? e.message : 'Invalid outcome');
      }
      return repos.transaction(() => {
        for (const n of effect.blockNumbers) repos.internalDnc.add(n, 'Asked not to be called');
        for (const a of effect.activities) repos.activities.add(a);
        const contact = repos.contacts.update(id, effect.patch) as Contact;
        return { contact, celebrate: effect.celebrate, blocked: effect.blockNumbers };
      });
    },

    skip(): SkipStatus & {
      pacing: { label: string; credits: number }[];
      entries: ReturnType<Repositories['skipLedger']['listAll']>;
    } {
      const { settings, clk } = ctx();
      const today = localDateOf(clk.now, clk.timeZone);
      const all = repos.skipLedger.listAll();
      const status = skipStatus(all, settings, today);
      return {
        ...status,
        pacing: settings.skipGeniePacing,
        entries: all
          .filter((e) => e.date >= status.cycle.start && e.date <= status.cycle.end)
          .reverse(),
      };
    },

    logSkip(body: unknown) {
      const b = (body ?? {}) as Record<string, unknown>;
      const { clk } = ctx();
      const date =
        typeof b.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.date)
          ? b.date
          : localDateOf(clk.now, clk.timeZone);
      const contactId =
        typeof b.contactId === 'string' && repos.contacts.get(b.contactId) ? b.contactId : null;
      return repos.skipLedger.add({
        id: newId(),
        contactId,
        date,
        searchType: b.searchType === 'address' ? 'address' : 'name',
        note: typeof b.note === 'string' && b.note.trim() ? b.note.trim() : null,
      });
    },
  };
}
