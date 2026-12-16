import type { Contact } from './types.ts';
import type { ContactInput, ContactPatch } from './contact.ts';

/**
 * Merge an imported row into an existing contact.
 *
 * Rules (conservative: the import never erases your work):
 * - Phones and emails not already on the contact are appended. Existing ones keep their
 *   DNC tick, text consent and label.
 * - Listing facts (MLS #, status, status date, price, DOM, drops, agent, office) are replaced
 *   only when the import's status date is newer than the one on file. Replacing them clears
 *   the MLS check, so the contact has to be verified again before a call.
 * - Every other field is filled only when it's blank on the contact. Notes are appended.
 * - An off-limits reason in the import is added if the contact has none; it's never removed.
 * - Never touched: name, stage, attempts, last-contacted, follow-up, archived, MLS check date
 *   (except the clearing above), tags, type.
 */
export interface MergeResult {
  patch: ContactPatch;
  changes: string[];
}

const LISTING_FIELDS = [
  'mlsNumber',
  'mlsStatus',
  'statusDate',
  'lastListPrice',
  'dom',
  'priceDropCount',
  'listingAgent',
  'listingOffice',
] as const;

const FILL_FIELDS = [
  'propertyAddress',
  'city',
  'zip',
  ...LISTING_FIELDS,
  'ownerOfRecord',
  'ownerMailingAddress',
  'llcOfficers',
  'lastSalePrice',
  'lastSaleDate',
  'homestead',
  'floodOrEvacZone',
  'permitsNote',
  'skipOwnerName',
  'skipMatch',
  'skipType',
  'trueValueLow',
  'trueValueHigh',
  'verdict',
  'whyItFailed',
  'valueAddAngle',
  'opener',
] as const;

const LABEL: Partial<Record<keyof Contact, string>> = {
  ownerOfRecord: 'owner of record',
  llcOfficers: 'LLC officers',
  skipOwnerName: 'skip-trace name',
  mlsStatus: 'MLS status',
  lastListPrice: 'list price',
};

const blank = (v: unknown) => v === null || v === undefined || v === '';

export function mergeIntoExisting(existing: Contact, incoming: ContactInput): MergeResult {
  const patch: ContactPatch = {};
  const changes: string[] = [];
  const p = patch as Record<string, unknown>;

  // Phones
  const have = new Set(existing.phones.map((x) => x.number));
  const newPhones = (incoming.phones ?? []).filter((x) => !have.has(x.number));
  if (newPhones.length) {
    patch.phones = [
      ...existing.phones.map((x) => ({
        id: x.id,
        number: x.number,
        label: x.label,
        source: x.source,
        dncChecked: x.dncChecked,
        dncCheckedAt: x.dncCheckedAt,
        textConsent: x.textConsent,
      })),
      ...newPhones,
    ];
    changes.push(`${newPhones.length} new ${newPhones.length === 1 ? 'phone' : 'phones'}`);
  }

  // Emails
  const haveEmail = new Set(existing.emails.map((e) => e.address.toLowerCase()));
  const newEmails = (incoming.emails ?? []).filter((e) => !haveEmail.has(e.address.toLowerCase()));
  if (newEmails.length) {
    patch.emails = [...existing.emails, ...newEmails];
    changes.push(`${newEmails.length} new ${newEmails.length === 1 ? 'email' : 'emails'}`);
  }

  // Newer listing data replaces the old listing facts.
  const newerListing =
    Boolean(incoming.statusDate) &&
    (!existing.statusDate || String(incoming.statusDate) > existing.statusDate);
  if (newerListing) {
    let changed = false;
    for (const f of LISTING_FIELDS) {
      const v = incoming[f];
      if (!blank(v) && v !== existing[f]) {
        p[f] = v;
        changed = true;
      }
    }
    if (changed) {
      changes.push(
        `newer listing data (${incoming.mlsStatus ?? 'status'} on ${incoming.statusDate})`,
      );
      if (existing.mlsStatusCheckedAt) p.mlsStatusCheckedAt = null;
    }
  }

  // Fill blanks
  const filled: string[] = [];
  for (const f of FILL_FIELDS) {
    if (f in p) continue;
    const v = incoming[f];
    if (!blank(v) && blank(existing[f])) {
      p[f] = v;
      filled.push(LABEL[f] ?? f);
    }
  }
  // isLLC is a boolean that defaults to false, so only ever turn it on.
  if (incoming.isLLC && !existing.isLLC) {
    patch.isLLC = true;
    filled.push('LLC flag');
  }
  if (filled.length) changes.push(`filled ${filled.join(', ')}`);

  // Notes are appended, not replaced, unless the same text is already there.
  const note = incoming.notes?.trim();
  if (note && !(existing.notes ?? '').includes(note)) {
    patch.notes = existing.notes ? `${existing.notes}\n${note}` : note;
    changes.push('added notes');
  }

  if (incoming.offLimitsReason && !existing.offLimitsReason) {
    patch.offLimitsReason = incoming.offLimitsReason;
    changes.push(`marked off-limits: ${incoming.offLimitsReason}`);
  }

  return { patch, changes };
}
