import Papa from 'papaparse';
import type { ContactInput } from './contact.ts';
import { normalizePhone } from './phone.ts';
import { MLS_STATUSES, SOURCES, type MlsStatus, type SkipMatch, type Source } from './types.ts';

// ---------------------------------------------------------------------------------------------
// Target columns
// ---------------------------------------------------------------------------------------------

/** Pipeline batch format, in template order. All optional except address or a name. */
export const PIPELINE_COLUMNS = [
  'address',
  'city',
  'zip',
  'mlsNumber',
  'mlsStatus',
  'statusDate',
  'listPrice',
  'dom',
  'priceDrops',
  'listingAgent',
  'listingOffice',
  'ownerOfRecord',
  'ownerMailingAddress',
  'isLLC',
  'llcOfficers',
  'skipOwnerName',
  'skipMatch',
  'skipType',
  'phone1',
  'phone2',
  'phone3',
  'phone4',
  'email1',
  'email2',
  'email3',
  'lastSalePrice',
  'lastSaleDate',
  'homestead',
  'zone',
  'permitsNote',
  'trueValueLow',
  'trueValueHigh',
  'verdict',
  'whyItFailed',
  'valueAddAngle',
  'opener',
  'notes',
  'source',
  'batchId',
  'offLimitsReason',
] as const;

/** Extra targets used by the call-list layout: cells holding several values split on ";". */
export const EXTRA_COLUMNS = ['morePhones', 'moreEmails'] as const;

export type TargetColumn = (typeof PIPELINE_COLUMNS)[number] | (typeof EXTRA_COLUMNS)[number];
export const TARGET_COLUMNS: readonly TargetColumn[] = [...PIPELINE_COLUMNS, ...EXTRA_COLUMNS];

/** Maps each target column to a source header in the file (or null = not imported). */
export type ColumnMapping = Partial<Record<TargetColumn, string | null>>;

export type PresetId = 'pipeline' | 'callList' | 'custom';

/** Lucas's existing call-list sheet. Keys are the sheet's headers. */
export const CALL_LIST_HEADERS: Record<string, TargetColumn> = {
  Address: 'address',
  'Owner (skip trace)': 'skipOwnerName',
  'Phone 1': 'phone1',
  'Phone 2': 'phone2',
  Email: 'email1',
  Match: 'skipMatch',
  'List price': 'listPrice',
  DOM: 'dom',
  'Owner of record (county)': 'ownerOfRecord',
  'More phones': 'morePhones',
  'More emails': 'moreEmails',
  Notes: 'notes',
};

export const PRESET_LABEL: Record<PresetId, string> = {
  pipeline: 'Pipeline batch',
  callList: 'Call list sheet',
  custom: 'Custom columns',
};

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Pick the preset whose columns the file matches best. */
export function detectPreset(headers: string[]): PresetId {
  const have = new Set(headers.map(norm));
  // "Owner (skip trace)" and "Owner of record (county)" only exist in the call-list sheet.
  if (have.has(norm('Owner (skip trace)')) || have.has(norm('Owner of record (county)')))
    return 'callList';
  const callListHits = Object.keys(CALL_LIST_HEADERS).filter((h) => have.has(norm(h))).length;
  const pipelineHits = PIPELINE_COLUMNS.filter((c) => have.has(norm(c))).length;
  if (pipelineHits >= 3 && pipelineHits >= callListHits) return 'pipeline';
  if (callListHits >= 6) return 'callList';
  return 'custom';
}

/** Build the mapping for a preset. "custom" auto-matches any header that equals a target name. */
export function mappingFor(preset: PresetId, headers: string[]): ColumnMapping {
  const byNorm = new Map(headers.map((h) => [norm(h), h]));
  const m: ColumnMapping = {};
  if (preset === 'callList') {
    for (const [sheet, target] of Object.entries(CALL_LIST_HEADERS)) {
      const h = byNorm.get(norm(sheet));
      if (h) m[target] = h;
    }
    return m;
  }
  for (const t of TARGET_COLUMNS) {
    const h = byNorm.get(norm(t));
    if (h) m[t] = h;
  }
  return m;
}

// ---------------------------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------------------------

export interface ParsedCsv {
  headers: string[];
  rows: Record<string, string>[];
}

/** Parse CSV text: strips a BOM, honors quoted commas/newlines, trims headers, drops blank rows. */
export function parseCsv(text: string): ParsedCsv {
  const clean = text.replace(/^\uFEFF/, '');
  const res = Papa.parse<string[]>(clean, { skipEmptyLines: 'greedy' });
  const [headerRow, ...body] = res.data;
  if (!headerRow) return { headers: [], rows: [] };
  // Make duplicate or empty headers unique so no column is silently lost.
  const seen = new Map<string, number>();
  const headers = headerRow.map((h, i) => {
    const base = h.replace(/^\uFEFF/, '').trim() || `Column ${i + 1}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base} (${n})`;
  });
  const rows = body.map((cells) =>
    Object.fromEntries(headers.map((h, i) => [h, (cells[i] ?? '').trim()])),
  );
  return { headers, rows };
}

// ---------------------------------------------------------------------------------------------
// Value parsers
// ---------------------------------------------------------------------------------------------

export function parseMoney(v: string): number | null {
  if (!v) return null;
  const s = v.replace(/[$,\s]/g, '');
  const k = /^(\d+(?:\.\d+)?)k$/i.exec(s);
  if (k) return Math.round(Number(k[1]) * 1000);
  const n = Number(s);
  return Number.isFinite(n) && s !== '' ? n : null;
}

export function parseInt0(v: string): number | null {
  const n = parseMoney(v);
  return n === null ? null : Math.round(n);
}

/** Accepts 2026-12-01, 12/1/2026, 12/1/26, 12-01-2026. Returns YYYY-MM-DD or null. */
export function parseDate(v: string): string | null {
  if (!v) return null;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(v);
  if (m) return fmt(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})$/.exec(v);
  if (m) {
    let y = Number(m[3]);
    if (y < 100) y += y >= 70 ? 1900 : 2000;
    return fmt(y, Number(m[1]), Number(m[2]));
  }
  return null;
}

function fmt(y: number, mo: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d)
    return null;
  return dt.toISOString().slice(0, 10);
}

export function parseBool(v: string): boolean | null {
  const s = v.trim().toLowerCase();
  if (['y', 'yes', 'true', '1', 'x', 'homestead', 'hx'].includes(s)) return true;
  if (['n', 'no', 'false', '0', 'none'].includes(s)) return false;
  return null;
}

const STATUS_ALIASES: Record<string, MlsStatus> = {
  cancelled: 'Canceled',
  canceled: 'Canceled',
  expired: 'Expired',
  active: 'Active',
  pending: 'Pending',
  sold: 'Sold',
  closed: 'Sold',
  tempoffmarket: 'Temporarily Off-Market',
  temporarilyoffmarket: 'Temporarily Off-Market',
  tom: 'Temporarily Off-Market',
  withdrawnconditional: 'Withdrawn Conditional',
  withdrawn: 'Withdrawn Conditional',
};

export function parseMlsStatus(v: string): MlsStatus | null {
  if (!v) return null;
  const exact = MLS_STATUSES.find((s) => s.toLowerCase() === v.toLowerCase());
  return exact ?? STATUS_ALIASES[norm(v)] ?? 'Unknown';
}

function parseSkipMatch(v: string): SkipMatch | null {
  const s = v.trim().toLowerCase();
  if (!s) return null;
  if (s.startsWith('h')) return 'High';
  if (s.startsWith('m')) return 'Medium';
  if (s.startsWith('l')) return 'Low';
  return 'None';
}

function parseSource(v: string, fallback: Source): Source {
  if (!v) return fallback;
  return SOURCES.find((s) => s.toLowerCase() === v.toLowerCase()) ?? 'Other';
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Business entities whose officers are listed on Sunbiz. Trusts are not.
const LLC_RE = /\b(L\.?L\.?C|P\.?L\.?L\.?C|INC|CORP|CORPORATION|LTD|L\.?L\.?P)\b\.?/i;

// ---------------------------------------------------------------------------------------------
// Row -> contact
// ---------------------------------------------------------------------------------------------

export interface RowResult {
  input: ContactInput | null;
  errors: string[];
  warnings: string[];
}

export interface RowOptions {
  batchId: string;
  defaultSource: Source;
}

export function rowToContact(
  row: Record<string, string>,
  mapping: ColumnMapping,
  opts: RowOptions,
): RowResult {
  const get = (t: TargetColumn) => {
    const h = mapping[t];
    return h ? (row[h] ?? '').trim() : '';
  };
  const errors: string[] = [];
  const warnings: string[] = [];

  let address = get('address');
  let city = get('city');
  let zipCell = get('zip');
  // Sheets often hold "12 Palm Ln, Largo FL 33770" in one cell. Split it when there are no
  // separate city/ZIP values, so the PCPAO search gets the street alone.
  if (address && !city) {
    const m =
      /^([^,]*\d[^,]*),\s*([A-Za-z .'-]+?)(?:,?\s+FL(?:ORIDA)?)?(?:,?\s+(\d{5})(?:-\d{4})?)?$/i.exec(
        address,
      );
    if (m?.[1] && m[2]) {
      address = m[1].trim();
      city = m[2].trim();
      if (!zipCell && m[3]) zipCell = m[3];
    }
  }
  const skipName = get('skipOwnerName');
  const owner = get('ownerOfRecord');
  if (!address && !skipName && !owner) {
    errors.push('Needs an address or a name');
    return { input: null, errors, warnings };
  }

  // Phones: phone1-4 plus "More phones" split on ; (commas and slashes also accepted).
  const rawPhones = [
    get('phone1'),
    get('phone2'),
    get('phone3'),
    get('phone4'),
    ...get('morePhones').split(/[;,/|\n]/),
  ]
    .map((p) => p.trim())
    .filter(Boolean);
  const phones: string[] = [];
  for (const raw of rawPhones) {
    const n = normalizePhone(raw);
    if (!n) warnings.push(`Skipped phone "${raw}" (not 10 digits)`);
    else if (!phones.includes(n)) phones.push(n);
  }

  const rawEmails = [
    get('email1'),
    get('email2'),
    get('email3'),
    ...get('moreEmails').split(/[;,\s]+/),
  ]
    .map((e) => e.trim())
    .filter(Boolean);
  const emails: string[] = [];
  for (const raw of rawEmails) {
    const e = raw.toLowerCase();
    if (!EMAIL_RE.test(e)) warnings.push(`Skipped email "${raw}"`);
    else if (!emails.includes(e)) emails.push(e);
  }

  const num = (t: TargetColumn, parse: (v: string) => number | null) => {
    const v = get(t);
    const n = parse(v);
    if (v && n === null) warnings.push(`${t}: "${v}" is not a number`);
    return n;
  };
  const date = (t: TargetColumn) => {
    const v = get(t);
    const d = parseDate(v);
    if (v && !d) warnings.push(`${t}: "${v}" is not a date`);
    return d;
  };

  const isLLCcell = parseBool(get('isLLC'));
  const isLLC = isLLCcell ?? (owner ? LLC_RE.test(owner) : false);

  const words = skipName.split(/\s+/).filter(Boolean);
  const lastName = words.length > 1 ? (words.pop() ?? '') : '';
  const firstName = words.join(' ');

  const zip = zipCell.slice(0, 5);
  const offLimits = get('offLimitsReason');

  const input: ContactInput = {
    type: 'expired',
    firstName,
    lastName,
    phones: phones.map((number) => ({ number, source: 'skip_trace' as const, label: '' })),
    emails: emails.map((address) => ({ address })),
    propertyAddress: address || null,
    city: city || null,
    zip: zip || null,
    mlsNumber: get('mlsNumber') || null,
    mlsStatus: parseMlsStatus(get('mlsStatus')),
    // Always empty on import: every contact must pass the MLS check on the day you call.
    mlsStatusCheckedAt: null,
    statusDate: date('statusDate'),
    lastListPrice: num('listPrice', parseMoney),
    dom: num('dom', parseInt0),
    priceDropCount: num('priceDrops', parseInt0),
    listingAgent: get('listingAgent') || null,
    listingOffice: get('listingOffice') || null,
    ownerOfRecord: owner || null,
    ownerMailingAddress: get('ownerMailingAddress') || null,
    isLLC,
    llcOfficers: get('llcOfficers') || null,
    skipOwnerName: skipName || null,
    skipMatch: parseSkipMatch(get('skipMatch')),
    skipType: get('skipType').toLowerCase().startsWith('a')
      ? 'address'
      : get('skipType').toLowerCase().startsWith('n')
        ? 'name'
        : null,
    lastSalePrice: num('lastSalePrice', parseMoney),
    lastSaleDate: date('lastSaleDate'),
    homestead: parseBool(get('homestead')),
    floodOrEvacZone: get('zone') || null,
    permitsNote: get('permitsNote') || null,
    trueValueLow: num('trueValueLow', parseMoney),
    trueValueHigh: num('trueValueHigh', parseMoney),
    verdict: get('verdict') || null,
    whyItFailed: get('whyItFailed') || null,
    valueAddAngle: get('valueAddAngle') || null,
    opener: get('opener') || null,
    notes: get('notes') || null,
    source: parseSource(get('source'), opts.defaultSource),
    batchId: get('batchId') || opts.batchId,
    offLimitsReason: offLimits || null,
    stage: 'Prep',
  };

  if (input.skipType === 'address')
    warnings.push('Skip traced by address; your process is by name');
  return { input, errors, warnings };
}

// ---------------------------------------------------------------------------------------------
// Needs-prep summary (phase 4 replaces this with the full prep checklist)
// ---------------------------------------------------------------------------------------------

export interface PrepGaps {
  noOwner: boolean;
  llcNoOfficers: boolean;
  noPhone: boolean;
  offLimits: boolean;
}

export function prepGaps(c: ContactInput): PrepGaps {
  return {
    noOwner: !c.ownerOfRecord,
    llcNoOfficers: Boolean(c.isLLC) && !c.llcOfficers,
    noPhone: (c.phones ?? []).length === 0,
    offLimits: Boolean(c.offLimitsReason),
  };
}

// ---------------------------------------------------------------------------------------------
// Template
// ---------------------------------------------------------------------------------------------

/** Header-only template, so a forgotten example row can never be imported as a real contact. */
export function templateCsv(): string {
  return Papa.unparse({ fields: [...PIPELINE_COLUMNS], data: [] });
}
