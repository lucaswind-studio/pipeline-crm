import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { InternalDncEntry, Settings } from '../../shared/types.ts';
import { formatPhone } from '../../shared/phone.ts';
import { planningTakeHome } from '../../shared/settings.ts';
import { api } from '../api.ts';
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
import { money, relativeTime } from '../format.ts';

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
          <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">
            The credit ledger and the 90-used warning arrive in phase 5.
          </p>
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
              <span className="shrink-0 text-gray-400">{d.addedAt.slice(0, 10)}</span>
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
