import type { Contact, ContactType, Email, Phone, Stage } from './types.ts';
import { newId } from './id.ts';

export const DEFAULT_STAGE: Record<ContactType, Stage> = {
  expired: 'New',
  buyer: 'Lead',
  sphere: 'Active Relationship',
};

export type PhoneInput = Partial<Omit<Phone, 'internalDnc'>> & { number: string };
export type EmailInput = Partial<Email> & { address: string };
export type ContactInput = Partial<Omit<Contact, 'phones' | 'emails'>> & {
  type: ContactType;
  phones?: PhoneInput[];
  emails?: EmailInput[];
};

export function makePhone(p: PhoneInput): Phone {
  return {
    id: p.id ?? newId(),
    number: p.number,
    label: p.label ?? '',
    source: p.source ?? 'manual',
    dncChecked: p.dncChecked ?? false,
    dncCheckedAt: p.dncCheckedAt ?? null,
    internalDnc: false,
    textConsent: p.textConsent ?? false,
  };
}

export function makeEmail(e: EmailInput): Email {
  return { id: e.id ?? newId(), address: e.address.trim(), label: e.label ?? '' };
}

export type ContactPatch = Partial<
  Omit<Contact, 'id' | 'phones' | 'emails' | 'createdAt' | 'updatedAt'>
> & {
  phones?: PhoneInput[];
  emails?: EmailInput[];
};

export function displayName(
  c: Pick<Contact, 'firstName' | 'lastName' | 'ownerOfRecord' | 'propertyAddress'>,
): string {
  const n = `${c.firstName} ${c.lastName}`.trim();
  return n || c.ownerOfRecord || c.propertyAddress || 'Unnamed contact';
}

/** Fill every field of a Contact from a partial input. */
export function makeContact(input: ContactInput, now: Date): Contact {
  const ts = now.toISOString();
  return {
    id: input.id ?? newId(),
    type: input.type,
    tags: input.tags ?? [],
    archived: input.archived ?? false,
    isDemo: input.isDemo ?? false,
    firstName: input.firstName ?? '',
    lastName: input.lastName ?? '',
    phones: (input.phones ?? []).map(makePhone),
    emails: (input.emails ?? []).map(makeEmail),
    mailingAddress: input.mailingAddress ?? null,
    propertyAddress: input.propertyAddress ?? null,
    city: input.city ?? null,
    zip: input.zip ?? null,
    mlsNumber: input.mlsNumber ?? null,
    mlsStatus: input.mlsStatus ?? null,
    mlsStatusCheckedAt: input.mlsStatusCheckedAt ?? null,
    statusDate: input.statusDate ?? null,
    lastListPrice: input.lastListPrice ?? null,
    dom: input.dom ?? null,
    priceDropCount: input.priceDropCount ?? null,
    listingAgent: input.listingAgent ?? null,
    listingOffice: input.listingOffice ?? null,
    ownerOfRecord: input.ownerOfRecord ?? null,
    ownerMailingAddress: input.ownerMailingAddress ?? null,
    isLLC: input.isLLC ?? false,
    llcOfficers: input.llcOfficers ?? null,
    lastSalePrice: input.lastSalePrice ?? null,
    lastSaleDate: input.lastSaleDate ?? null,
    homestead: input.homestead ?? null,
    floodOrEvacZone: input.floodOrEvacZone ?? null,
    permitsNote: input.permitsNote ?? null,
    skipOwnerName: input.skipOwnerName ?? null,
    skipMatch: input.skipMatch ?? null,
    skipTracedAt: input.skipTracedAt ?? null,
    skipType: input.skipType ?? null,
    plannedCallBy: input.plannedCallBy ?? null,
    trueValueLow: input.trueValueLow ?? null,
    trueValueHigh: input.trueValueHigh ?? null,
    verdict: input.verdict ?? null,
    whyItFailed: input.whyItFailed ?? null,
    valueAddAngle: input.valueAddAngle ?? null,
    opener: input.opener ?? null,
    notes: input.notes ?? null,
    offLimitsReason: input.offLimitsReason ?? null,
    letterSentAt: input.letterSentAt ?? null,
    emailSentAt: input.emailSentAt ?? null,
    agreementSigned: input.agreementSigned ?? false,
    agreementSignedAt: input.agreementSignedAt ?? null,
    budgetMin: input.budgetMin ?? null,
    budgetMax: input.budgetMax ?? null,
    areas: input.areas ?? null,
    timeline: input.timeline ?? null,
    relationship: input.relationship ?? null,
    personalRelationship: input.personalRelationship ?? null,
    desiredTouchCadenceDays: input.desiredTouchCadenceDays ?? null,
    stage: input.stage ?? DEFAULT_STAGE[input.type],
    source: input.source ?? null,
    batchId: input.batchId ?? null,
    lastContactedAt: input.lastContactedAt ?? null,
    nextFollowUpAt: input.nextFollowUpAt ?? null,
    attemptCount: input.attemptCount ?? 0,
    createdAt: input.createdAt ?? ts,
    updatedAt: input.updatedAt ?? ts,
  };
}

/** Absentee owner: the owner's mailing address differs from the property address. */
export function isAbsentee(c: Pick<Contact, 'propertyAddress' | 'ownerMailingAddress'>): boolean {
  if (!c.propertyAddress || !c.ownerMailingAddress) return false;
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  return !norm(c.ownerMailingAddress).startsWith(norm(c.propertyAddress));
}
