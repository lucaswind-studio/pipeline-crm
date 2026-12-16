import { useRef, useState, type DragEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  PRESET_LABEL,
  TARGET_COLUMNS,
  type ColumnMapping,
  type PresetId,
  type TargetColumn,
} from '../../shared/csvImport.ts';
import { formatPhone } from '../../shared/phone.ts';
import { api, type ImportPreview, type ImportRequest, type ImportResult } from '../api.ts';
import { useApp } from '../AppContext.tsx';
import { Banner, Button, Card, Field, PageHeader, inputClass } from '../components/ui.tsx';

interface Loaded {
  name: string;
  csv: string;
}

export function IntakeScreen() {
  const { bumpData, refresh } = useApp();
  const [file, setFile] = useState<Loaded | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [batchId, setBatchId] = useState('');
  const [merge, setMerge] = useState(true);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  async function runPreview(req: ImportRequest) {
    setBusy(true);
    try {
      const p = await api.intakePreview(req);
      setPreview(p);
      setBatchId(p.batchId);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read the file.');
    } finally {
      setBusy(false);
    }
  }

  async function load(f: File) {
    if (!/\.(csv|txt)$/i.test(f.name) && f.type !== 'text/csv') {
      setError(
        'Choose a .csv file. In Google Sheets or Excel, use File → Download / Save As → CSV.',
      );
      return;
    }
    const csv = await f.text();
    setFile({ name: f.name, csv });
    setResult(null);
    setPreview(null);
    await runPreview({ csv, merge });
  }

  function currentReq(over: Partial<ImportRequest> = {}): ImportRequest | null {
    if (!file || !preview) return null;
    return {
      csv: file.csv,
      preset: preview.preset,
      mapping: preview.mapping,
      batchId,
      merge,
      ...over,
    };
  }

  async function commit() {
    const req = currentReq();
    if (!req) return;
    setBusy(true);
    try {
      setResult(await api.intakeCommit(req));
      bumpData();
      void refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Import failed. Nothing was saved.');
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setFile(null);
    setPreview(null);
    setResult(null);
    setError(null);
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files[0];
    if (f) void load(f);
  }

  if (result) {
    return (
      <>
        <PageHeader title="Intake" />
        <Card title="Import complete">
          <p className="text-sm">
            Imported <strong>{result.imported}</strong>{' '}
            {result.imported === 1 ? 'contact' : 'contacts'} into batch{' '}
            <code>{result.batchId}</code>.
            {result.skippedDuplicates > 0 &&
              ` Skipped ${result.skippedDuplicates} duplicates with nothing new.`}
            {result.errors > 0 && ` Skipped ${result.errors} rows with errors.`}
          </p>
          <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">
            Every imported contact still needs today's MLS status check before it can be called.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link
              to={`/contacts?q=${encodeURIComponent(result.batchId)}`}
              className="inline-flex min-h-11 items-center rounded-lg bg-accent-600 px-4 text-sm font-medium text-white hover:bg-accent-700"
            >
              View this batch
            </Link>
            <Button onClick={reset}>Import another file</Button>
          </div>
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Intake">
        {preview && (
          <Button
            variant="primary"
            disabled={busy || preview.counts.new + preview.counts.merge === 0}
            onClick={() => void commit()}
          >
            {commitLabel(preview.counts.new, preview.counts.merge)}
          </Button>
        )}
      </PageHeader>
      <div className="space-y-6">
        {error && <Banner tone="error">{error}</Banner>}

        {!file ? (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={`rounded-xl border-2 border-dashed p-10 text-center ${
              dragging
                ? 'border-accent-600 bg-accent-50 dark:bg-gray-900'
                : 'border-gray-300 dark:border-gray-700'
            }`}
          >
            <p className="mb-4 text-sm text-gray-600 dark:text-gray-400">
              Drop a Pipeline batch CSV or your call-list sheet (saved as CSV) here.
            </p>
            <Button variant="primary" onClick={() => inputRef.current?.click()}>
              Choose CSV file
            </Button>
            <input
              ref={inputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              aria-label="CSV file"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void load(f);
              }}
            />
            <p className="mt-6 text-sm">
              <a
                href="/api/intake/template.csv"
                download
                className="text-accent-700 underline dark:text-accent-500"
              >
                Download the Pipeline batch template
              </a>
            </p>
          </div>
        ) : (
          preview && (
            <>
              <Card>
                <div className="grid gap-4 sm:grid-cols-3">
                  <div>
                    <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">
                      File
                    </span>
                    <span className="block truncate text-sm">{file.name}</span>
                    <button
                      type="button"
                      className="text-sm text-accent-700 underline dark:text-accent-500"
                      onClick={reset}
                    >
                      Choose a different file
                    </button>
                  </div>
                  <Field label="Format">
                    <select
                      className={inputClass}
                      value={preview.preset}
                      disabled={busy}
                      onChange={(e) => {
                        const r = currentReq({
                          preset: e.target.value as PresetId,
                          mapping: undefined,
                        });
                        if (r) void runPreview(r);
                      }}
                    >
                      {(Object.keys(PRESET_LABEL) as PresetId[]).map((p) => (
                        <option key={p} value={p}>
                          {PRESET_LABEL[p]}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Batch name" hint="Used to find this import later.">
                    <input
                      className={inputClass}
                      value={batchId}
                      onChange={(e) => setBatchId(e.target.value)}
                      onBlur={() => {
                        const r = currentReq();
                        if (r && batchId !== preview.batchId) void runPreview(r);
                      }}
                    />
                  </Field>
                </div>
                <label className="mt-4 flex min-h-11 items-start gap-3 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-5 accent-accent-600"
                    checked={merge}
                    disabled={busy}
                    onChange={(e) => {
                      setMerge(e.target.checked);
                      const r = currentReq({ merge: e.target.checked });
                      if (r) void runPreview(r);
                    }}
                  />
                  <span>
                    Merge new info into existing contacts
                    <span className="block text-xs text-gray-500 dark:text-gray-400">
                      Adds new phones and emails, fills blank fields, appends notes, and updates
                      listing facts when the status date is newer. Never overwrites your edits,
                      stage or DNC ticks.
                    </span>
                  </span>
                </label>
              </Card>

              <MappingEditor
                headers={preview.headers}
                mapping={preview.mapping}
                open={preview.preset === 'custom'}
                disabled={busy}
                onChange={(mapping) => {
                  const r = currentReq({ mapping, preset: 'custom' });
                  if (r) void runPreview(r);
                }}
              />

              <Summary p={preview} />
              <PreviewTable p={preview} />
            </>
          )
        )}
      </div>
    </>
  );
}

function commitLabel(add: number, merge: number): string {
  const parts = [];
  if (add) parts.push(`Import ${add} new`);
  if (merge) parts.push(`${add ? 'merge' : 'Merge'} ${merge}`);
  return parts.length ? parts.join(', ') : 'Nothing to import';
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'warn' | 'error' }) {
  const color =
    tone === 'error'
      ? 'text-red-700 dark:text-red-400'
      : tone === 'warn'
        ? 'text-amber-700 dark:text-amber-300'
        : '';
  return (
    <div className="rounded-lg bg-gray-50 p-4 dark:bg-gray-950">
      <div className={`text-2xl font-semibold tabular-nums ${color}`}>{value}</div>
      <div className="text-sm text-gray-600 dark:text-gray-400">{label}</div>
    </div>
  );
}

function Summary({ p }: { p: ImportPreview }) {
  const n = p.needsPrep;
  const items = [
    n.noOwner && `${n.noOwner} missing the owner of record (PCPAO)`,
    n.llcNoOfficers &&
      `${n.llcNoOfficers} LLC ${n.llcNoOfficers === 1 ? 'owner' : 'owners'} without officers (Sunbiz)`,
    n.noPhone && `${n.noPhone} with no phone number yet`,
    n.offLimits && `${n.offLimits} marked off-limits (will import but never be queued)`,
  ].filter(Boolean);
  return (
    <Card title={`${p.total} rows found`}>
      <div className="grid grid-cols-3 gap-3">
        <Stat label="New, will import" value={p.counts.new} />
        <Stat
          label="Duplicates, skipped"
          value={p.counts.duplicate}
          tone={p.counts.duplicate ? 'warn' : undefined}
        />
        <Stat
          label="Errors, skipped"
          value={p.counts.error}
          tone={p.counts.error ? 'error' : undefined}
        />
      </div>
      {p.counts.new > 0 && (
        <div className="mt-5">
          <h3 className="mb-2 text-sm font-semibold">Needs prep</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm text-gray-700 dark:text-gray-300">
            <li>All {n.mlsCheck} need today's MLS status check before calling.</li>
            {items.map((t) => (
              <li key={String(t)}>{t}</li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

const STATUS_STYLE = {
  new: 'bg-accent-50 text-accent-700 dark:bg-gray-800 dark:text-accent-500',
  merge: 'bg-sky-50 text-sky-800 dark:bg-sky-950 dark:text-sky-200',
  duplicate: 'bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200',
  error: 'bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300',
} as const;

function PreviewTable({ p }: { p: ImportPreview }) {
  const shown = new Set(p.rows.map((r) => r.line));
  const moreProblems = p.problems.filter((r) => !shown.has(r.line));
  const rows = [...p.rows, ...moreProblems];
  return (
    <Card
      title={
        moreProblems.length
          ? 'First 20 rows, plus every other skipped row'
          : `First ${p.rows.length} rows`
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-gray-500 dark:text-gray-400">
            <tr>
              <th className="py-2 pr-3 font-medium">Line</th>
              <th className="py-2 pr-3 font-medium">Status</th>
              <th className="py-2 pr-3 font-medium">Name</th>
              <th className="py-2 pr-3 font-medium">Address</th>
              <th className="py-2 pr-3 font-medium">Phones</th>
              <th className="py-2 font-medium">Notes</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.line} className="border-t border-gray-100 align-top dark:border-gray-800">
                <td className="py-2 pr-3 tabular-nums text-gray-500">{r.line}</td>
                <td className="py-2 pr-3">
                  <span
                    className={`rounded px-1.5 py-0.5 text-xs font-medium ${STATUS_STYLE[r.status]}`}
                  >
                    {r.status}
                  </span>
                </td>
                <td className="py-2 pr-3">{r.name || '—'}</td>
                <td className="py-2 pr-3">{r.address || '—'}</td>
                <td className="py-2 pr-3 whitespace-nowrap tabular-nums">
                  {r.phones.length ? r.phones.map((x) => <div key={x}>{formatPhone(x)}</div>) : '—'}
                </td>
                <td className="py-2 text-xs">
                  {r.duplicateOf && (
                    <div>
                      {r.status === 'merge' ? 'Merges into' : `Same ${r.duplicateOf.reason} as`}{' '}
                      {r.duplicateOf.contactId ? (
                        <Link className="underline" to={`/contacts/${r.duplicateOf.contactId}`}>
                          {r.duplicateOf.name}
                        </Link>
                      ) : (
                        r.duplicateOf.name
                      )}
                    </div>
                  )}
                  {r.mergeChanges.length > 0 && <div>Adds {r.mergeChanges.join('; ')}</div>}
                  {r.offLimits && (
                    <div className="text-red-700 dark:text-red-400">Off-limits: {r.offLimits}</div>
                  )}
                  {r.errors.map((e) => (
                    <div key={e} className="text-red-700 dark:text-red-400">
                      {e}
                    </div>
                  ))}
                  {r.warnings.map((w) => (
                    <div key={w} className="text-amber-700 dark:text-amber-300">
                      {w}
                    </div>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function MappingEditor({
  headers,
  mapping,
  open,
  disabled,
  onChange,
}: {
  headers: string[];
  mapping: ColumnMapping;
  open: boolean;
  disabled: boolean;
  onChange: (m: ColumnMapping) => void;
}) {
  const mapped = TARGET_COLUMNS.filter((t) => mapping[t]).length;
  const used = new Set(Object.values(mapping).filter(Boolean));
  const unused = headers.filter((h) => !used.has(h));
  return (
    <details
      open={open}
      className="rounded-xl bg-white p-5 ring-1 ring-gray-200 dark:bg-gray-900 dark:ring-gray-800"
    >
      <summary className="cursor-pointer text-base font-semibold">
        Columns: {mapped} matched
        {unused.length > 0 && `, ${unused.length} in the file not imported`}
      </summary>
      {unused.length > 0 && (
        <p className="mt-3 text-sm text-gray-600 dark:text-gray-400">
          Not imported: {unused.join(', ')}
        </p>
      )}
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {TARGET_COLUMNS.map((t: TargetColumn) => (
          <Field key={t} label={t}>
            <select
              className={inputClass}
              disabled={disabled}
              value={mapping[t] ?? ''}
              onChange={(e) => onChange({ ...mapping, [t]: e.target.value || null })}
            >
              <option value="">— not imported —</option>
              {headers.map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </select>
          </Field>
        ))}
      </div>
    </details>
  );
}
