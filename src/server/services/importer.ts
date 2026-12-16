import type { Repositories } from '../repos/types.ts';
import type { ContactInput } from '../../shared/contact.ts';
import type { DuplicateMatch, Source } from '../../shared/types.ts';
import { addressKey } from '../../shared/address.ts';
import {
  detectPreset,
  mappingFor,
  parseCsv,
  prepGaps,
  rowToContact,
  TARGET_COLUMNS,
  type ColumnMapping,
  type PresetId,
} from '../../shared/csvImport.ts';
import { localDateOf } from '../../shared/time.ts';
import { HttpError } from './contacts.ts';
import { mergeIntoExisting } from '../../shared/merge.ts';
import type { ContactPatch } from '../../shared/contact.ts';

export interface ImportRequest {
  csv: string;
  preset?: PresetId;
  mapping?: ColumnMapping;
  batchId?: string;
  defaultSource?: Source;
  /** Merge new info into matching existing contacts (default true). */
  merge?: boolean;
}

export type RowStatus = 'new' | 'merge' | 'duplicate' | 'error';

export interface RowPreview {
  line: number; // 1-based line in the file, header = line 1
  status: RowStatus;
  name: string;
  address: string;
  phones: string[];
  offLimits: string | null;
  duplicateOf: DuplicateMatch | null;
  /** For status "merge": what will be added to the existing contact. */
  mergeChanges: string[];
  errors: string[];
  warnings: string[];
}

export interface ImportPreview {
  headers: string[];
  preset: PresetId;
  mapping: ColumnMapping;
  batchId: string;
  total: number;
  counts: Record<RowStatus, number>;
  needsPrep: {
    mlsCheck: number;
    noOwner: number;
    llcNoOfficers: number;
    noPhone: number;
    offLimits: number;
  };
  rows: RowPreview[]; // first 20
  problems: RowPreview[]; // every error/duplicate row (up to 200), so nothing hides past row 20
}

const MAX_ROWS = 20_000;

function analyze(repos: Repositories, req: ImportRequest, now: Date) {
  if (typeof req.csv !== 'string' || !req.csv.trim())
    throw new HttpError(400, 'The file is empty.');
  const { headers, rows } = parseCsv(req.csv);
  if (headers.length === 0) throw new HttpError(400, 'No header row found.');
  if (rows.length > MAX_ROWS)
    throw new HttpError(400, `Too many rows (${rows.length}). Split the file under ${MAX_ROWS}.`);

  const preset = req.preset ?? detectPreset(headers);
  const mapping: ColumnMapping = req.mapping ?? mappingFor(preset, headers);
  for (const [k, v] of Object.entries(mapping)) {
    if (!(TARGET_COLUMNS as readonly string[]).includes(k))
      throw new HttpError(400, `Unknown column "${k}"`);
    if (v && !headers.includes(v)) throw new HttpError(400, `The file has no column "${v}"`);
  }

  const tz = repos.settings.get().timezone;
  const stamp = now
    .toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' })
    .replace(':', '');
  const batchId = req.batchId?.trim() || `batch-${localDateOf(now, tz)}-${stamp}`;
  const opts = { batchId, defaultSource: req.defaultSource ?? 'Matrix Expired' };

  // Keys seen earlier in this same file, so a row repeated in the file is a duplicate too.
  const seenAddr = new Map<string, number>();
  const seenPhone = new Map<string, number>();
  const seenEmail = new Map<string, number>();
  const mergedInto = new Set<string>();

  const results = rows.map((row, i) => {
    const line = i + 2;
    const r = rowToContact(row, mapping, opts);
    const c = r.input;
    const preview: RowPreview = {
      line,
      status: 'new',
      name: c ? `${c.firstName ?? ''} ${c.lastName ?? ''}`.trim() || c.ownerOfRecord || '' : '',
      address: c ? [c.propertyAddress, c.city].filter(Boolean).join(', ') : '',
      phones: c?.phones?.map((p) => p.number) ?? [],
      offLimits: c?.offLimitsReason ?? null,
      duplicateOf: null,
      mergeChanges: [],
      errors: r.errors,
      warnings: r.warnings,
    };
    if (!c) {
      preview.status = 'error';
      return { preview, input: null, merge: null };
    }
    const key = addressKey(c.propertyAddress, c.zip);
    // In-file duplicates compare on street only (ZIPs are often missing in sheets).
    const streetKey = addressKey(c.propertyAddress);
    const phones = (c.phones ?? []).map((p) => p.number);
    const emails = (c.emails ?? []).map((e) => e.address);

    const existing = repos.contacts.findDuplicates({ addressKey: key, phones, emails });
    const dbMatch = existing[0];
    let merge: { contactId: string; patch: ContactPatch; changes: string[] } | null = null;
    if (dbMatch) {
      preview.status = 'duplicate';
      preview.duplicateOf = dbMatch;
      const target = req.merge === false ? null : repos.contacts.get(dbMatch.contactId);
      // Two rows in one file can't both merge into the same contact; the first one wins.
      if (target && !mergedInto.has(target.id)) {
        const m = mergeIntoExisting(target, c);
        if (m.changes.length) {
          preview.status = 'merge';
          preview.mergeChanges = m.changes;
          merge = { contactId: target.id, ...m };
          mergedInto.add(target.id);
        }
      }
    } else {
      const byAddr = streetKey ? seenAddr.get(streetKey) : undefined;
      const byPhone = phones.map((p) => seenPhone.get(p)).find((x) => x !== undefined);
      const byEmail = emails.map((e) => seenEmail.get(e)).find((x) => x !== undefined);
      const hit: [number, DuplicateMatch['reason']] | null =
        byAddr !== undefined
          ? [byAddr, 'address']
          : byPhone !== undefined
            ? [byPhone, 'phone']
            : byEmail !== undefined
              ? [byEmail, 'email']
              : null;
      if (hit) {
        preview.status = 'duplicate';
        preview.duplicateOf = { contactId: '', name: `the row on line ${hit[0]}`, reason: hit[1] };
      }
    }
    if (preview.status === 'new') {
      if (streetKey) seenAddr.set(streetKey, line);
      for (const p of phones) if (!seenPhone.has(p)) seenPhone.set(p, line);
      for (const e of emails) if (!seenEmail.has(e)) seenEmail.set(e, line);
    }
    return { preview, input: preview.status === 'new' ? c : null, merge };
  });

  return { headers, preset, mapping, batchId, results };
}

export function previewImport(repos: Repositories, req: ImportRequest, now: Date): ImportPreview {
  const { headers, preset, mapping, batchId, results } = analyze(repos, req, now);
  const counts: Record<RowStatus, number> = { new: 0, merge: 0, duplicate: 0, error: 0 };
  const needsPrep = { mlsCheck: 0, noOwner: 0, llcNoOfficers: 0, noPhone: 0, offLimits: 0 };
  for (const r of results) {
    counts[r.preview.status]++;
    if (!r.input) continue;
    const g = prepGaps(r.input);
    needsPrep.mlsCheck++;
    if (g.noOwner) needsPrep.noOwner++;
    if (g.llcNoOfficers) needsPrep.llcNoOfficers++;
    if (g.noPhone) needsPrep.noPhone++;
    if (g.offLimits) needsPrep.offLimits++;
  }
  return {
    headers,
    preset,
    mapping,
    batchId,
    total: results.length,
    counts,
    needsPrep,
    rows: results.slice(0, 20).map((r) => r.preview),
    problems: results
      .filter((r) => r.preview.status !== 'new' && r.preview.status !== 'merge')
      .slice(0, 200)
      .map((r) => r.preview),
  };
}

export function commitImport(repos: Repositories, req: ImportRequest, now: Date) {
  const { batchId, results } = analyze(repos, req, now);
  const toCreate = results.map((r) => r.input).filter((x): x is ContactInput => x !== null);
  const merges = results.map((r) => r.merge).filter((m) => m !== null);
  const ids = repos.transaction(() => {
    const created = toCreate.map((c) => repos.contacts.create(c).id);
    for (const m of merges) {
      repos.contacts.update(m.contactId, m.patch);
      repos.activities.add({
        contactId: m.contactId,
        timestamp: now.toISOString(),
        kind: 'note',
        outcome: null,
        notes: `Merged from import ${batchId}: ${m.changes.join('; ')}`,
      });
    }
    return created;
  });
  return {
    batchId,
    imported: ids.length,
    merged: merges.length,
    skippedDuplicates: results.filter((r) => r.preview.status === 'duplicate').length,
    errors: results.filter((r) => r.preview.status === 'error').length,
  };
}
