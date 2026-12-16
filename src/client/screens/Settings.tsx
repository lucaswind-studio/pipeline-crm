import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { InternalDncEntry, Settings } from '../../shared/types.ts';
import { formatPhone } from '../../shared/phone.ts';
import { planningTakeHome } from '../../shared/settings.ts';
import { api, type CalendarItem, type CalendarStatus, type SkipSummary } from '../api.ts';
import { applyTheme, useApp } from '../AppContext.tsx';
import {
  Banner,
  Button,
  Card,
  Field,
  Input,
  NumberInput,
  PageHeader,
  inputClass,
} from '../components/ui.tsx';
import { dateTime, money, relativeTime, shortDate } from '../format.ts';

type Notice = { tone: 'info' | 'error'; text: string } | null;

export function SettingsScreen() {
  const { settings } = useApp();
  if (!settings) return <PageHeader title="Settings" />;
  // Remount the form if the theme is toggled from the sidebar so the draft stays in sync.
  return <SettingsForm key={settings.theme} settings={settings} />;
}

function SettingsForm({ settings }: { settings: Settings }) {
  const { status, refresh, setSettings } = useApp();
  const [draft, setDraft] = useState<Settings>(settings);
  const [notice, setNotice] = useState<Notice>(null);
  const [saving, setSaving] = useState(false);

  const dirty = JSON.stringify(draft) !== JSON.stringify(settings);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setDraft({ ...draft, [k]: v });

  async function save() {
    setSaving(true);
    try {
      const saved = await api.saveSettings(draft);
      setDraft(saved);
      setSettings(saved);
      applyTheme(saved.theme);
      setNotice({ tone: 'info', text: 'Settings saved.' });
    } catch (e) {
      setNotice({ tone: 'error', text: e instanceof Error ? e.message : 'Could not save.' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <PageHeader title="Settings">
        <Button variant="primary" onClick={() => void save()} disabled={!dirty || saving}>
          {saving ? 'Saving…' : 'Save changes'}
        </Button>
      </PageHeader>

      <div className="space-y-6">
        {notice && <Banner tone={notice.tone}>{notice.text}</Banner>}

        <Card title="Income and goals">
          <Grid>
            <Field label="Your split (%)">
              <NumberInput value={draft.splitPct} onChange={(n) => set('splitPct', n)} step="1" />
            </Field>
            <Field label="Default commission (%)">
              <NumberInput
                value={draft.defaultCommissionPct}
                onChange={(n) => set('defaultCommissionPct', n)}
                step="0.1"
              />
            </Field>
            <Field label="Planning sale price">
              <NumberInput
                value={draft.planningSalePrice}
                onChange={(n) => set('planningSalePrice', n)}
                step="5000"
              />
            </Field>
          </Grid>
          <p className="mt-3 text-sm text-gray-600 dark:text-gray-400">
            {money(draft.planningSalePrice)} × {draft.defaultCommissionPct}% × {draft.splitPct}% ={' '}
            <strong className="text-gray-900 dark:text-gray-100">
              {money(planningTakeHome(draft))}
            </strong>{' '}
            take-home per closing.
            {planningTakeHome(draft) > 0 && (
              <>
                {' '}
                That's {Math.ceil(draft.yearlyGoal / planningTakeHome(draft))} closings for the
                yearly goal.
              </>
            )}
          </p>
          <div className="mt-5">
            <Grid>
              <Field label="Yearly take-home goal">
                <NumberInput
                  value={draft.yearlyGoal}
                  onChange={(n) => set('yearlyGoal', n)}
                  step="1000"
                />
              </Field>
              <Field label="Goal year">
                <NumberInput value={draft.goalYear} onChange={(n) => set('goalYear', n)} />
              </Field>
            </Grid>
          </div>
          <fieldset className="mt-5">
            <legend className="mb-2 text-sm font-medium text-gray-700 dark:text-gray-300">
              Quarterly take-home targets
            </legend>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {draft.quarterlyTargets.map((q, i) => (
                <Field key={i} label={`Q${i + 1}`}>
                  <NumberInput
                    value={q}
                    step="1000"
                    onChange={(n) => {
                      const next = [...draft.quarterlyTargets] as Settings['quarterlyTargets'];
                      next[i] = n;
                      set('quarterlyTargets', next);
                    }}
                  />
                </Field>
              ))}
            </div>
          </fieldset>
        </Card>

        <Card title="Prospecting targets">
          <Grid>
            <Field label="Daily dial minimum" hint="Weekdays at or above this keep your streak.">
              <NumberInput
                value={draft.dailyDialMinimum}
                onChange={(n) => set('dailyDialMinimum', n)}
              />
            </Field>
            <Field label="Live conversations / week">
              <NumberInput
                value={draft.weeklyTargets.liveConversations}
                onChange={(n) =>
                  set('weeklyTargets', { ...draft.weeklyTargets, liveConversations: n })
                }
              />
            </Field>
            <Field label="Listing appointments held / week">
              <NumberInput
                value={draft.weeklyTargets.listingAppointmentsHeld}
                onChange={(n) =>
                  set('weeklyTargets', { ...draft.weeklyTargets, listingAppointmentsHeld: n })
                }
              />
            </Field>
            <Field label="Open houses / week">
              <NumberInput
                value={draft.weeklyTargets.openHouses}
                onChange={(n) => set('weeklyTargets', { ...draft.weeklyTargets, openHouses: n })}
              />
            </Field>
            <Field label="Sphere calls / week">
              <NumberInput
                value={draft.weeklyTargets.sphereCalls}
                onChange={(n) => set('weeklyTargets', { ...draft.weeklyTargets, sphereCalls: n })}
              />
            </Field>
          </Grid>
        </Card>

        <Card title="Expired cadence">
          <Grid>
            <Field label="Call attempts">
              <NumberInput
                value={draft.cadenceMaxAttempts}
                onChange={(n) => set('cadenceMaxAttempts', n)}
              />
            </Field>
            <Field label="Over this many days">
              <NumberInput
                value={draft.cadenceWindowDays}
                onChange={(n) => set('cadenceWindowDays', n)}
              />
            </Field>
          </Grid>
        </Card>

        <Card title="Skip Genie">
          <Grid>
            <Field label="Searches per billing cycle">
              <NumberInput
                value={draft.skipGenieAllowance}
                onChange={(n) => set('skipGenieAllowance', n)}
              />
            </Field>
            <Field
              label="Billing renewal date"
              hint="The cycle restarts on this day each month. Unused credits may not roll over."
            >
              <Input
                type="date"
                value={draft.skipGenieRenewalDate}
                onChange={(e) => set('skipGenieRenewalDate', e.target.value)}
              />
            </Field>
          </Grid>
          <fieldset className="mt-5">
            <legend className="mb-2 text-sm font-medium text-gray-700 dark:text-gray-300">
              Suggested pacing
            </legend>
            <div className="space-y-2">
              {draft.skipGeniePacing.map((row, i) => (
                <div key={i} className="flex gap-2">
                  <input
                    aria-label={`Pacing row ${i + 1} label`}
                    className={inputClass}
                    value={row.label}
                    onChange={(e) => {
                      const next = draft.skipGeniePacing.map((r, j) =>
                        j === i ? { ...r, label: e.target.value } : r,
                      );
                      set('skipGeniePacing', next);
                    }}
                  />
                  <div className="w-28 shrink-0">
                    <NumberInput
                      aria-label={`Pacing row ${i + 1} credits`}
                      value={row.credits}
                      onChange={(n) => {
                        const next = draft.skipGeniePacing.map((r, j) =>
                          j === i ? { ...r, credits: n } : r,
                        );
                        set('skipGeniePacing', next);
                      }}
                    />
                  </div>
                  <Button
                    variant="ghost"
                    aria-label={`Remove pacing row ${i + 1}`}
                    onClick={() =>
                      set(
                        'skipGeniePacing',
                        draft.skipGeniePacing.filter((_, j) => j !== i),
                      )
                    }
                  >
                    Remove
                  </Button>
                </div>
              ))}
              <Button
                onClick={() =>
                  set('skipGeniePacing', [...draft.skipGeniePacing, { label: '', credits: 0 }])
                }
              >
                Add row
              </Button>
            </div>
          </fieldset>
        </Card>

        <Card title="Calendar export">
          <Grid>
            <Field label="Time for date-only items">
              <Input
                type="time"
                value={draft.calendarDefaultTime}
                onChange={(e) => set('calendarDefaultTime', e.target.value)}
              />
            </Field>
            <Field label="Default range (days)">
              <NumberInput
                value={draft.calendarRangeDays}
                onChange={(n) => set('calendarRangeDays', n)}
              />
            </Field>
          </Grid>
          <label className="mt-4 flex min-h-11 items-start gap-3">
            <input
              type="checkbox"
              className="mt-1 size-5 accent-accent-600"
              checked={draft.calendarIncludePhone}
              onChange={(e) => set('calendarIncludePhone', e.target.checked)}
            />
            <span className="text-sm">
              Include phone numbers in exported events
              <span className="block text-xs text-gray-500 dark:text-gray-400">
                Off by default: exported events are stored in Google's cloud.
              </span>
            </span>
          </label>
          <CalendarExport defaultDays={settings.calendarRangeDays} timezone={settings.timezone} />
        </Card>

        <Card title="General">
          <Grid>
            <Field label="Time zone" hint='Decides when "today" starts and ends.'>
              <Input value={draft.timezone} onChange={(e) => set('timezone', e.target.value)} />
            </Field>
            <Field label="Theme">
              <select
                className={inputClass}
                value={draft.theme}
                onChange={(e) => set('theme', e.target.value === 'dark' ? 'dark' : 'light')}
              >
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </Field>
          </Grid>
          <p className="mt-4 text-sm text-gray-600 dark:text-gray-400">
            This app does not scrub against the National or Florida Do Not Call lists. Do that
            outside the app before calling, and confirm requirements with your broker at 1 Palm.
          </p>
        </Card>

        <SkipLedgerCard timezone={settings.timezone} />

        <InternalDncCard />

        <DataCard
          lastBackupAt={status?.lastBackupAt ?? null}
          demoLoaded={status?.demoLoaded ?? false}
          timezone={settings.timezone}
          onChanged={refresh}
          setNotice={setNotice}
        />
      </div>
    </>
  );
}

function Grid({ children }: { children: ReactNode }) {
  return <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{children}</div>;
}

function DataCard({
  lastBackupAt,
  demoLoaded,
  timezone,
  onChanged,
  setNotice,
}: {
  lastBackupAt: string | null;
  demoLoaded: boolean;
  timezone: string;
  onChanged: () => Promise<void>;
  setNotice: (n: Notice) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<string>) {
    setBusy(true);
    try {
      setNotice({ tone: 'info', text: await fn() });
      await onChanged();
    } catch (e) {
      setNotice({ tone: 'error', text: e instanceof Error ? e.message : 'Something went wrong.' });
    } finally {
      setBusy(false);
    }
  }

  async function importFile(file: File) {
    await run(async () => {
      const json: unknown = JSON.parse(await file.text());
      const r = await api.importBackup(json);
      return `Restored ${r.contacts} contacts, ${r.activities} activities, ${r.tasks} tasks and ${r.deals} deals. Your previous data was copied to the backups folder first.`;
    });
  }

  return (
    <div id="data">
      <Card title="Data and backups">
        <p className="mb-4 text-sm text-gray-600 dark:text-gray-400">
          Last backed up {relativeTime(lastBackupAt, timezone)}. A copy is saved to{' '}
          <code>data/backups</code> once a day; the newest 14 are kept.
        </p>
        <div className="flex flex-wrap gap-3">
          <Button
            disabled={busy}
            onClick={() => void run(async () => `Saved ${(await api.backupNow()).file}.`)}
          >
            Back up now
          </Button>
          <a
            href="/api/export"
            download
            className="inline-flex min-h-11 items-center rounded-lg bg-white px-4 text-sm font-medium ring-1 ring-gray-300 hover:bg-gray-50 dark:bg-gray-900 dark:ring-gray-700 dark:hover:bg-gray-800"
          >
            Export all data (JSON)
          </a>
          <Button disabled={busy} onClick={() => fileRef.current?.click()}>
            Import backup (JSON)
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (
                f &&
                window.confirm('Importing replaces ALL current data with the backup. Continue?')
              ) {
                void importFile(f);
              }
            }}
          />
        </div>
        <div className="mt-6 border-t border-gray-200 pt-4 dark:border-gray-800">
          <p className="mb-3 text-sm text-gray-600 dark:text-gray-400">
            Demo data uses clearly fake people and 555 numbers.
          </p>
          {demoLoaded ? (
            <Button
              variant="danger"
              disabled={busy}
              onClick={() =>
                void run(async () => `Removed ${(await api.clearDemo()).removed} demo contacts.`)
              }
            >
              Clear demo data
            </Button>
          ) : (
            <Button
              disabled={busy}
              onClick={() =>
                void run(async () => `Loaded ${(await api.loadDemo()).contacts} demo contacts.`)
              }
            >
              Load demo data
            </Button>
          )}
        </div>
      </Card>
    </div>
  );
}

function InternalDncCard() {
  const [list, setList] = useState<InternalDncEntry[] | null>(null);
  const [number, setNumber] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api
      .internalDnc()
      .then((l) => live && setList(l))
      .catch(
        (e: unknown) =>
          live && setError(e instanceof Error ? e.message : 'Could not load the list.'),
      );
    return () => {
      live = false;
    };
  }, []);

  async function add(e: FormEvent) {
    e.preventDefault();
    try {
      await api.addInternalDnc(number, reason || null);
      setList(await api.internalDnc());
      setNumber('');
      setReason('');
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add.');
    }
  }

  return (
    <Card title="Internal do-not-call list">
      <p className="mb-4 text-sm text-gray-600 dark:text-gray-400">
        Numbers here are blocked from calls and texts on every contact, permanently, and stay
        blocked after any re-import.
      </p>
      <form onSubmit={(e) => void add(e)} className="mb-4 flex flex-wrap gap-2">
        <input
          aria-label="Phone number to block"
          placeholder="Phone number"
          type="tel"
          className={`${inputClass} w-44!`}
          value={number}
          onChange={(e) => setNumber(e.target.value)}
        />
        <input
          aria-label="Reason"
          placeholder="Reason (optional)"
          className={`${inputClass} min-w-48! flex-1`}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <Button type="submit" disabled={!number.trim()}>
          Block number
        </Button>
      </form>
      {error && <Banner tone="error">{error}</Banner>}
      {list && list.length > 0 ? (
        <ul className="max-h-64 divide-y divide-gray-100 overflow-auto text-sm dark:divide-gray-800">
          {list.map((d) => (
            <li key={d.number} className="flex justify-between gap-4 py-2">
              <span className="tabular-nums">{formatPhone(d.number)}</span>
              <span className="truncate text-gray-500 dark:text-gray-400">{d.reason ?? ''}</span>
              <span className="shrink-0 text-gray-500">{d.addedAt.slice(0, 10)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-gray-500 dark:text-gray-400">
          {list ? 'No numbers blocked yet.' : 'Loading…'}
        </p>
      )}
    </Card>
  );
}

function SkipLedgerCard({ timezone }: { timezone: string }) {
  const [s, setS] = useState<SkipSummary | null>(null);
  const [searchType, setSearchType] = useState<'name' | 'address'>('name');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api
      .skip()
      .then((r) => live && setS(r))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : 'Could not load.'));
    return () => {
      live = false;
    };
  }, []);

  async function log(e: FormEvent) {
    e.preventDefault();
    try {
      await api.logSkip({ searchType, note: note.trim() || null });
      setS(await api.skip());
      setNote('');
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not log.');
    }
  }

  const pct = s && s.allowance > 0 ? Math.min(100, (s.used / s.allowance) * 100) : 0;

  return (
    <Card title="Skip Genie credits">
      {error && <Banner tone="error">{error}</Banner>}
      {s && (
        <>
          <p className="text-sm text-gray-600 dark:text-gray-400">
            Cycle {shortDate(s.cycle.start, timezone)} to {shortDate(s.cycle.end, timezone)}
          </p>
          <p className="mt-2 text-2xl font-semibold tabular-nums">
            {s.used}{' '}
            <span className="text-base font-normal text-gray-500">of {s.allowance} used</span>
          </p>
          <div
            role="progressbar"
            aria-label="Skip Genie credits used"
            aria-valuemin={0}
            aria-valuemax={s.allowance}
            aria-valuenow={s.used}
            className="mt-2 h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800"
          >
            <div
              className={`h-full ${s.warn ? 'bg-amber-500' : 'bg-accent-600'}`}
              style={{ width: `${pct}%` }}
            />
          </div>
          <p className="mt-2 text-sm">
            {s.remaining} left · {s.usedToday} used today
          </p>
          {s.warn && (
            <div className="mt-3">
              <Banner tone="warn">
                {s.remaining === 0
                  ? 'No credits left this cycle.'
                  : `Only ${s.remaining} credits left this cycle. Skip only owners you'll call in the next two days.`}
              </Banner>
            </div>
          )}
          {s.pacing.length > 0 && (
            <ul className="mt-4 space-y-1 text-sm text-gray-600 dark:text-gray-400">
              {s.pacing.map((p, i) => (
                <li key={i}>
                  {p.label}: <span className="font-medium tabular-nums">{p.credits}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <form onSubmit={(e) => void log(e)} className="mt-5 flex flex-wrap gap-2">
        <select
          aria-label="Search type"
          className={`${inputClass} w-36!`}
          value={searchType}
          onChange={(e) => setSearchType(e.target.value === 'address' ? 'address' : 'name')}
        >
          <option value="name">By name</option>
          <option value="address">By address</option>
        </select>
        <input
          aria-label="Skip note"
          placeholder="Note (optional)"
          className={`${inputClass} min-w-48! flex-1`}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <Button type="submit">Log a search</Button>
      </form>
      <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
        Searches marked from a contact's prep checklist are logged automatically. Use this for
        searches made outside the app.
      </p>

      {s && s.entries.length > 0 && (
        <table className="mt-4 w-full text-sm">
          <caption className="sr-only">Searches this cycle</caption>
          <thead>
            <tr className="text-left text-xs text-gray-500">
              <th className="py-1 font-medium">Date</th>
              <th className="py-1 font-medium">Type</th>
              <th className="py-1 font-medium">Note</th>
            </tr>
          </thead>
          <tbody>
            {s.entries.slice(0, 50).map((e) => (
              <tr key={e.id} className="border-t border-gray-100 dark:border-gray-800">
                <td className="py-1.5 tabular-nums">{shortDate(e.date, timezone)}</td>
                <td className="py-1.5">{e.searchType === 'address' ? 'Address' : 'Name'}</td>
                <td className="py-1.5 text-gray-600 dark:text-gray-400">
                  {e.note ?? (e.contactId ? 'From a contact' : '—')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

const RANGE_CHOICES = [7, 14, 30, 60, 90];

function CalendarExport({ defaultDays, timezone }: { defaultDays: number; timezone: string }) {
  const [days, setDays] = useState(defaultDays);
  const [items, setItems] = useState<CalendarItem[] | null>(null);
  const [status, setStatus] = useState<CalendarStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    Promise.all([api.calendarPreview(days), api.calendarStatus()])
      .then(([p, st]) => {
        if (!live) return;
        setItems(p.items);
        setStatus(st);
      })
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : 'Could not load.'));
    return () => {
      live = false;
    };
  }, [days]);

  async function download() {
    setBusy(true);
    try {
      const res = await fetch(api.calendarFileUrl(days));
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const url = URL.createObjectURL(new Blob([await res.text()], { type: 'text/calendar' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'pipeline.ics';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus(await api.calendarStatus());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Export failed.');
    } finally {
      setBusy(false);
    }
  }

  const choices = RANGE_CHOICES.includes(defaultDays)
    ? RANGE_CHOICES
    : [...RANGE_CHOICES, defaultDays].sort((a, b) => a - b);

  return (
    <div className="mt-5 border-t border-gray-200 pt-5 dark:border-gray-800">
      {error && <Banner tone="error">{error}</Banner>}
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Export range"
          className={`${inputClass} w-44!`}
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
        >
          {choices.map((d) => (
            <option key={d} value={d}>
              Next {d} days
            </option>
          ))}
        </select>
        <Button variant="primary" onClick={() => void download()} disabled={busy}>
          Export calendar (.ics)
        </Button>
        {items && (
          <span className="text-sm text-gray-600 dark:text-gray-400">
            {items.length} {items.length === 1 ? 'event' : 'events'}
          </span>
        )}
      </div>
      <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
        Last exported {status?.lastExportAt ? relativeTime(status.lastExportAt, timezone) : 'never'}
        {status?.changedSinceExport && ' · items have changed since then'}. Import the file into
        your Pipeline calendar in Google Calendar; the README has the steps.
      </p>
      {items && items.length > 0 && (
        <ul className="mt-3 max-h-64 space-y-1 overflow-y-auto text-sm">
          {items.map((i) => (
            <li key={i.uid} className="flex gap-3">
              <span className="w-36 shrink-0 text-gray-500 tabular-nums">
                {dateTime(i.start, timezone)}
              </span>
              <span>{i.summary}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
