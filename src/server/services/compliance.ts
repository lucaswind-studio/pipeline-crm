import type { Repositories } from '../repos/types.ts';
import { MLS_STATUSES, type Contact, type MlsStatus } from '../../shared/types.ts';
import {
  CALLABLE_EXPIRED_STAGES,
  isRepresented,
  mlsVerifiedToday,
  prepChecklist,
  queueEligibility,
  sixMonthsFrom,
  skipTraceWindowOpen,
  type Clock,
} from '../../shared/compliance.ts';
import { localDateOf } from '../../shared/time.ts';
import { normalizePhone } from '../../shared/phone.ts';
import { newId } from '../../shared/id.ts';
import { displayName } from '../../shared/contact.ts';
import { HttpError } from './contacts.ts';

export interface VerifyResult {
  contact: Contact;
  /** Set when the owner re-listed: suggest a follow-up on this date. */
  suggestFollowUpOn: string | null;
}

export interface VerifyRow {
  id: string;
  name: string;
  propertyAddress: string | null;
  city: string | null;
  mlsNumber: string | null;
  mlsStatus: MlsStatus | null;
  mlsStatusCheckedAt: string | null;
  stage: string;
  /** Other gate problems that will still block the call after the MLS check. */
  otherBlocks: string[];
}

export function createComplianceService(repos: Repositories, clock: () => Date) {
  const clk = (): Clock => ({ now: clock(), timeZone: repos.settings.get().timezone });
  const mustGet = (id: string) => {
    const c = repos.contacts.get(id);
    if (!c) throw new HttpError(404, 'Contact not found');
    return c;
  };
  const parseStatus = (s: unknown): MlsStatus => {
    if (typeof s !== 'string' || !(MLS_STATUSES as readonly string[]).includes(s)) {
      throw new HttpError(400, `Unknown MLS status "${String(s)}"`);
    }
    return s as MlsStatus;
  };

  function verifyOne(id: string, status: MlsStatus): VerifyResult {
    const c = mustGet(id);
    if (c.type !== 'expired')
      throw new HttpError(400, 'Only expired-listing contacts have an MLS check');
    const k = clk();
    const ts = k.now.toISOString();
    const updated = repos.contacts.update(id, {
      mlsStatus: status,
      mlsStatusCheckedAt: ts,
    }) as Contact;
    repos.activities.add({
      contactId: id,
      timestamp: ts,
      kind: 'note',
      outcome: null,
      notes: `MLS status verified: ${status}${isRepresented(status) ? ' (represented, do not solicit)' : ''}`,
    });
    const relisted = isRepresented(status);
    return {
      contact: updated,
      suggestFollowUpOn: relisted ? sixMonthsFrom(localDateOf(k.now, k.timeZone)) : null,
    };
  }

  return {
    detailExtras(c: Contact) {
      const k = clk();
      return {
        prep: c.type === 'expired' ? prepChecklist(c, k) : null,
        eligibility: queueEligibility(c, k),
      };
    },

    verify(id: string, body: unknown): VerifyResult {
      return repos.transaction(() =>
        verifyOne(id, parseStatus((body as { status?: unknown })?.status)),
      );
    },

    verifyBulk(body: unknown) {
      const b = body as { ids?: unknown; status?: unknown };
      const status = parseStatus(b?.status);
      if (!Array.isArray(b?.ids) || b.ids.length === 0)
        throw new HttpError(400, 'Pick at least one contact');
      const ids = b.ids.map(String);
      return repos.transaction(() => {
        const results = ids.map((id) => verifyOne(id, status));
        return {
          updated: results.length,
          suggestFollowUpOn: results[0]?.suggestFollowUpOn ?? null,
        };
      });
    },

    /** Expired contacts in a calling stage that still need today's MLS check. */
    verifyToday(): VerifyRow[] {
      const k = clk();
      const todayIso = k.now.toISOString();
      return repos.contacts
        .listAll()
        .filter(
          (c) =>
            c.type === 'expired' &&
            !c.archived &&
            !c.offLimitsReason &&
            (CALLABLE_EXPIRED_STAGES as readonly string[]).includes(c.stage) &&
            !mlsVerifiedToday(c, k) &&
            // A re-listed owner with a follow-up already set stays out until that date.
            !(
              isRepresented(c.mlsStatus) &&
              c.nextFollowUpAt !== null &&
              c.nextFollowUpAt > todayIso
            ) &&
            // Long-term follow-ups only show up once their follow-up date arrives.
            !(
              c.stage === 'Long-Term Follow-Up' &&
              c.nextFollowUpAt !== null &&
              c.nextFollowUpAt > todayIso
            ),
        )
        .map((c) => ({
          id: c.id,
          name: displayName(c),
          propertyAddress: c.propertyAddress,
          city: c.city,
          mlsNumber: c.mlsNumber,
          mlsStatus: c.mlsStatus,
          mlsStatusCheckedAt: c.mlsStatusCheckedAt,
          stage: c.stage,
          otherBlocks: queueEligibility(c, k)
            .reasons.filter((r) => !['mls_not_verified', 'represented', 'sold'].includes(r.code))
            .map((r) => r.label),
        }))
        .sort(
          (a, b) => a.otherBlocks.length - b.otherBlocks.length || a.name.localeCompare(b.name),
        );
    },

    markSkipTraced(id: string, body: unknown) {
      const c = mustGet(id);
      const b = (body ?? {}) as { searchType?: unknown; match?: unknown };
      const searchType = b.searchType === 'address' ? 'address' : 'name';
      const k = clk();
      if (!skipTraceWindowOpen(c, k)) {
        throw new HttpError(
          409,
          c.plannedCallBy
            ? `Planned call by ${c.plannedCallBy} is more than 2 days out. Skip trace closer to the call.`
            : 'Set a planned call date within 2 days before skip tracing.',
        );
      }
      const ts = k.now.toISOString();
      const match = ['High', 'Medium', 'Low', 'None'].includes(String(b.match))
        ? (b.match as Contact['skipMatch'])
        : c.skipMatch;
      return repos.transaction(() => {
        repos.skipLedger.add({
          id: newId(),
          contactId: id,
          date: localDateOf(k.now, k.timeZone),
          searchType,
          note: null,
        });
        repos.activities.add({
          contactId: id,
          timestamp: ts,
          kind: 'skip_trace',
          outcome: null,
          notes: `Skip Genie search by ${searchType}`,
        });
        return repos.contacts.update(id, {
          skipTracedAt: ts,
          skipType: searchType,
          skipMatch: match,
        }) as Contact;
      });
    },

    setDncChecked(id: string, phoneId: string, body: unknown) {
      const c = mustGet(id);
      const checked = (body as { checked?: unknown })?.checked !== false;
      if (!c.phones.some((p) => p.id === phoneId)) throw new HttpError(404, 'Phone not found');
      const ts = clock().toISOString();
      const phones = c.phones.map((p) =>
        p.id === phoneId ? { ...p, dncChecked: checked, dncCheckedAt: checked ? ts : null } : p,
      );
      return repos.contacts.update(id, { phones }) as Contact;
    },

    addInternalDnc(body: unknown) {
      const b = (body ?? {}) as { number?: unknown; reason?: unknown; contactId?: unknown };
      const n = normalizePhone(String(b.number ?? ''));
      if (!n) throw new HttpError(400, 'Enter a 10-digit US phone number');
      const reason = typeof b.reason === 'string' && b.reason.trim() ? b.reason.trim() : null;
      return repos.transaction(() => {
        const entry = repos.internalDnc.add(n, reason);
        if (typeof b.contactId === 'string' && repos.contacts.get(b.contactId)) {
          repos.activities.add({
            contactId: b.contactId,
            timestamp: clock().toISOString(),
            kind: 'note',
            outcome: null,
            notes: `Added ${n} to the internal do-not-call list${reason ? `: ${reason}` : ''}`,
          });
        }
        return entry;
      });
    },
  };
}

export type ComplianceService = ReturnType<typeof createComplianceService>;
