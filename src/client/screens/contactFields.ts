import type { Contact, ContactType } from '../../shared/types.ts';
import { MLS_STATUSES, SOURCES } from '../../shared/types.ts';

export type FieldKind =
  'text' | 'textarea' | 'number' | 'money' | 'date' | 'instant' | 'bool' | 'triBool' | 'select';

export interface FieldDef {
  key: keyof Contact;
  label: string;
  kind: FieldKind;
  options?: readonly string[];
  wide?: boolean;
}

export interface SectionDef {
  title: string;
  types: readonly ContactType[];
  fields: FieldDef[];
}

const ALL: readonly ContactType[] = ['expired', 'buyer', 'sphere'];

export const SECTIONS: SectionDef[] = [
  {
    title: 'Call script',
    types: ['expired'],
    fields: [
      {
        key: 'opener',
        label: 'Opener (one specific observation about their listing)',
        kind: 'textarea',
        wide: true,
      },
      { key: 'whyItFailed', label: 'Why it failed', kind: 'textarea', wide: true },
      { key: 'valueAddAngle', label: 'Value-add angle', kind: 'textarea', wide: true },
      { key: 'verdict', label: 'Verdict', kind: 'text' },
      { key: 'trueValueLow', label: 'True value (low)', kind: 'money' },
      { key: 'trueValueHigh', label: 'True value (high)', kind: 'money' },
    ],
  },
  {
    title: 'Listing',
    types: ['expired'],
    fields: [
      { key: 'propertyAddress', label: 'Property address', kind: 'text' },
      { key: 'city', label: 'City', kind: 'text' },
      { key: 'zip', label: 'ZIP', kind: 'text' },
      { key: 'mlsNumber', label: 'MLS #', kind: 'text' },
      { key: 'mlsStatus', label: 'MLS status', kind: 'select', options: MLS_STATUSES },
      { key: 'mlsStatusCheckedAt', label: 'MLS status checked', kind: 'instant' },
      { key: 'statusDate', label: 'Status date', kind: 'date' },
      { key: 'lastListPrice', label: 'Last list price', kind: 'money' },
      { key: 'dom', label: 'Days on market', kind: 'number' },
      { key: 'priceDropCount', label: 'Price drops', kind: 'number' },
      { key: 'listingAgent', label: 'Listing agent', kind: 'text' },
      { key: 'listingOffice', label: 'Listing office', kind: 'text' },
    ],
  },
  {
    title: 'County / owner',
    types: ['expired'],
    fields: [
      { key: 'ownerOfRecord', label: 'Owner of record', kind: 'text' },
      { key: 'ownerMailingAddress', label: 'Owner mailing address', kind: 'text' },
      { key: 'isLLC', label: 'Owned by an LLC', kind: 'bool' },
      { key: 'llcOfficers', label: 'LLC officers (Sunbiz)', kind: 'text' },
      { key: 'lastSalePrice', label: 'Last sale price', kind: 'money' },
      { key: 'lastSaleDate', label: 'Last sale date', kind: 'date' },
      { key: 'homestead', label: 'Homestead', kind: 'triBool' },
      { key: 'floodOrEvacZone', label: 'Flood / evacuation zone', kind: 'text' },
      { key: 'permitsNote', label: 'Permits', kind: 'textarea', wide: true },
    ],
  },
  {
    title: 'Skip trace',
    types: ['expired'],
    fields: [
      { key: 'skipOwnerName', label: 'Name searched', kind: 'text' },
      {
        key: 'skipMatch',
        label: 'Match',
        kind: 'select',
        options: ['High', 'Medium', 'Low', 'None'],
      },
      { key: 'skipType', label: 'Searched by', kind: 'select', options: ['name', 'address'] },
      { key: 'skipTracedAt', label: 'Skip traced', kind: 'instant' },
      { key: 'plannedCallBy', label: 'Planned call by', kind: 'date' },
    ],
  },
  {
    title: 'Buyer',
    types: ['buyer'],
    fields: [
      { key: 'agreementSigned', label: 'Buyer agreement signed', kind: 'bool' },
      { key: 'agreementSignedAt', label: 'Agreement signed on', kind: 'instant' },
      { key: 'budgetMin', label: 'Budget (min)', kind: 'money' },
      { key: 'budgetMax', label: 'Budget (max)', kind: 'money' },
      { key: 'areas', label: 'Areas', kind: 'text' },
      { key: 'timeline', label: 'Timeline', kind: 'text' },
    ],
  },
  {
    title: 'Sphere',
    types: ['sphere'],
    fields: [
      { key: 'relationship', label: 'Relationship', kind: 'text' },
      { key: 'personalRelationship', label: 'Personal notes', kind: 'text' },
      { key: 'desiredTouchCadenceDays', label: 'Touch every (days)', kind: 'number' },
    ],
  },
  {
    title: 'Outreach and source',
    types: ALL,
    fields: [
      {
        key: 'offLimitsReason',
        label: 'Off-limits reason (blocks all calls)',
        kind: 'text',
        wide: true,
      },
      { key: 'source', label: 'Source', kind: 'select', options: SOURCES },
      { key: 'batchId', label: 'Batch', kind: 'text' },
      { key: 'letterSentAt', label: 'Letter sent', kind: 'instant' },
      { key: 'emailSentAt', label: 'Email sent', kind: 'instant' },
      { key: 'nextFollowUpAt', label: 'Next follow-up', kind: 'instant' },
      { key: 'notes', label: 'Notes', kind: 'textarea', wide: true },
    ],
  },
];
