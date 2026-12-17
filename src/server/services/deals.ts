import type { Repositories } from '../repos/types.ts';
import type { Contact, Deal } from '../../shared/types.ts';
import { dealCreateSchema, dealPatchSchema } from '../../shared/validation.ts';
import { incomeSummary, takeHome, type IncomeSummary } from '../../shared/income.ts';
import { displayName } from '../../shared/contact.ts';
import { localDateOf } from '../../shared/time.ts';
import { newId } from '../../shared/id.ts';
import { HttpError, parse } from './contacts.ts';

export interface DealRow extends Deal {
  contactName: string | null;
  takeHome: number;
}

export function createDealService(repos: Repositories, clock: () => Date) {
  const today = () => localDateOf(clock(), repos.settings.get().timezone);
  const contactOf = (id: string | null | undefined): Contact | null => {
    if (!id) return null;
    const c = repos.contacts.get(id);
    if (!c) throw new HttpError(400, 'That contact does not exist');
    return c;
  };
  const row = (d: Deal, names: Map<string, string>): DealRow => {
    let contactName: string | null = null;
    if (d.contactId) {
      if (!names.has(d.contactId)) {
        const c = repos.contacts.get(d.contactId);
        names.set(d.contactId, c ? displayName(c) : '');
      }
      contactName = names.get(d.contactId) || null;
    }
    return { ...d, contactName, takeHome: takeHome(d) };
  };
  const checkClosedDate = (d: Deal) => {
    if (d.status === 'closed' && d.closedDate && d.closedDate > today()) {
      throw new HttpError(
        400,
        'A closed date cannot be in the future. Keep it pending until then.',
      );
    }
  };

  /** Side effects of a deal becoming closed: timeline entry; a buyer moves to Closed, a listing to Sold. */
  const onClosed = (d: Deal) => {
    const c = contactOf(d.contactId);
    repos.activities.add({
      contactId: d.contactId,
      timestamp: clock().toISOString(),
      kind: 'closing',
      outcome: null,
      notes: `Closed: ${d.side === 'buyer' ? 'buyer' : 'listing'} side, take-home ${takeHome(d).toFixed(2)}`,
    });
    if (c && c.type === 'buyer' && c.stage !== 'Closed') {
      repos.contacts.update(c.id, { stage: 'Closed' });
    }
    if (c && c.type === 'expired' && d.side === 'listing' && c.stage !== 'Sold') {
      repos.contacts.update(c.id, { stage: 'Sold' });
    }
  };

  return {
    list(): { deals: DealRow[]; summary: IncomeSummary } {
      const names = new Map<string, string>();
      const deals = repos.deals.listAll();
      const sorted = [...deals].sort((a, b) =>
        (b.closedDate ?? b.createdAt).localeCompare(a.closedDate ?? a.createdAt),
      );
      return {
        deals: sorted.map((d) => row(d, names)),
        summary: incomeSummary(deals, repos.settings.get(), today()),
      };
    },

    create(body: unknown): { deal: DealRow; celebrate: boolean } {
      const b = parse(dealCreateSchema, body);
      contactOf(b.contactId);
      const s = repos.settings.get();
      const status = b.status ?? 'pending';
      const deal: Deal = {
        id: newId(),
        contactId: b.contactId ?? null,
        side: b.side,
        salePrice: b.salePrice,
        commissionPct: b.commissionPct ?? s.defaultCommissionPct,
        splitPct: b.splitPct ?? s.splitPct,
        status,
        closedDate: status === 'closed' ? (b.closedDate ?? today()) : null,
        createdAt: clock().toISOString(),
      };
      checkClosedDate(deal);
      return repos.transaction(() => {
        repos.deals.add(deal);
        if (status === 'closed') onClosed(deal);
        return { deal: row(deal, new Map()), celebrate: status === 'closed' };
      });
    },

    update(id: string, body: unknown): { deal: DealRow; celebrate: boolean } {
      const cur = repos.deals.get(id);
      if (!cur) throw new HttpError(404, 'Deal not found');
      const b = parse(dealPatchSchema, body);
      if (b.contactId !== undefined) contactOf(b.contactId);
      const patch = Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined));
      const next: Deal = { ...cur, ...patch };
      if (next.status === 'closed') next.closedDate = next.closedDate ?? today();
      else next.closedDate = null;
      checkClosedDate(next);
      const becameClosed = cur.status !== 'closed' && next.status === 'closed';
      return repos.transaction(() => {
        const saved = repos.deals.update(id, next) as Deal;
        if (becameClosed) onClosed(saved);
        return { deal: row(saved, new Map()), celebrate: becameClosed };
      });
    },
  };
}
