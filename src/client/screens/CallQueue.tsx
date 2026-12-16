import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { OUTCOMES, type Contact, type Outcome, type Phone } from '../../shared/types.ts';
import { OUTCOME_LABEL } from '../../shared/labels.ts';
import { BUCKET_LABEL, type QueueItem, type QueueMode } from '../../shared/queue.ts';
import { WRONG_NUMBER_LABEL, firstClearPhone } from '../../shared/cadence.ts';
import { displayName, isAbsentee } from '../../shared/contact.ts';
import { formatPhone } from '../../shared/phone.ts';
import { api } from '../api.ts';
import { useApp } from '../AppContext.tsx';
import { Banner, Button, PageHeader, inputClass } from '../components/ui.tsx';
import { dateTime, money, relativeTime } from '../format.ts';

/** Outcomes that need one more input before they are logged. */
type Pending = 'call_back_later' | 'appointment_set' | 'do_not_call';
const NEEDS_INPUT: readonly Outcome[] = ['call_back_later', 'appointment_set', 'do_not_call'];

const TOAST_MS = 2500;

function isTyping(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));
}

export function CallQueueScreen() {
  const { settings, bumpData } = useApp();
  const tz = settings?.timezone ?? 'America/New_York';
  const [mode, setMode] = useState<QueueMode>('main');
  const [items, setItems] = useState<QueueItem[] | null>(null);
  // Contacts handled or skipped this session stay out of view until the page is reloaded,
  // so a same-day call-back doesn't jump straight back to the top.
  const [handled, setHandled] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [loggedCount, setLoggedCount] = useState(0);

  const load = useCallback(async (m: QueueMode) => {
    const r = await api.queue(m);
    setItems(r.items);
  }, []);

  useEffect(() => {
    let live = true;
    api
      .queue(mode)
      .then((r) => live && setItems(r.items))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : 'Could not load.'));
    return () => {
      live = false;
    };
  }, [mode]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(t);
  }, [toast]);

  const remaining = useMemo(
    () => (items ?? []).filter((i) => !handled.has(i.contact.id)),
    [items, handled],
  );
  const current = remaining[0] ?? null;

  function switchMode(m: QueueMode) {
    if (m === mode) return;
    setItems(null);
    setHandled(new Set());
    setMode(m);
  }

  const markHandled = (id: string) => setHandled((h) => new Set(h).add(id));

  async function onLogged(contactId: string, celebrate: boolean, label: string) {
    markHandled(contactId);
    setLoggedCount((n) => n + 1);
    setToast(celebrate ? 'Appointment set. Nice work.' : `Logged: ${label}`);
    bumpData();
    try {
      await load(mode);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reload the queue.');
    }
  }

  return (
    <>
      <PageHeader title="Call Queue">
        <div role="tablist" aria-label="Queue" className="flex gap-1">
          {(
            [
              ['main', 'Expireds & follow-ups'],
              ['sphere', 'Sphere'],
            ] as const
          ).map(([m, label]) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => switchMode(m)}
              className={`min-h-11 rounded-lg px-4 text-sm font-medium ${
                mode === m
                  ? 'bg-accent-600 text-white'
                  : 'text-gray-700 ring-1 ring-gray-300 hover:bg-gray-50 dark:text-gray-300 dark:ring-gray-700 dark:hover:bg-gray-800'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </PageHeader>

      {error && (
        <div className="mb-4">
          <Banner tone="error">{error}</Banner>
        </div>
      )}

      {toast && (
        <div
          role="status"
          className="fixed right-4 bottom-4 z-50 rounded-lg bg-gray-900 px-4 py-3 text-sm font-medium text-white shadow-lg dark:bg-gray-100 dark:text-gray-900"
        >
          {toast}
        </div>
      )}

      {items === null ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : current ? (
        <>
          <p className="mb-3 text-sm text-gray-600 dark:text-gray-400">
            <span className="font-medium text-gray-900 dark:text-gray-100">
              1 of {remaining.length}
            </span>{' '}
            in the queue
            {loggedCount > 0 && <> · {loggedCount} logged this session</>}
          </p>
          <CallCard
            key={current.contact.id}
            item={current}
            timeZone={tz}
            onLogged={(celebrate, label) => void onLogged(current.contact.id, celebrate, label)}
            onSkip={() => markHandled(current.contact.id)}
            onError={setError}
          />
        </>
      ) : (
        <EmptyQueue mode={mode} hadItems={handled.size > 0} />
      )}
    </>
  );
}

function EmptyQueue({ mode, hadItems }: { mode: QueueMode; hadItems: boolean }) {
  return (
    <div className="rounded-xl bg-white p-8 text-center ring-1 ring-gray-200 dark:bg-gray-900 dark:ring-gray-800">
      <p className="text-lg font-semibold">
        {hadItems ? 'Queue done for this session.' : 'Nothing to call right now.'}
      </p>
      <p className="mx-auto mt-2 max-w-md text-sm text-gray-600 dark:text-gray-400">
        {mode === 'main' ? (
          <>
            Expireds only appear after you confirm their MLS status today and finish prep. Check{' '}
            <Link
              to="/verify"
              className="font-medium text-accent-700 underline dark:text-accent-500"
            >
              Verify today
            </Link>{' '}
            for contacts waiting on that.
          </>
        ) : (
          'No sphere contacts are past their touch cadence.'
        )}
      </p>
    </div>
  );
}

function CallCard({
  item,
  timeZone,
  onLogged,
  onSkip,
  onError,
}: {
  item: QueueItem;
  timeZone: string;
  onLogged: (celebrate: boolean, label: string) => void;
  onSkip: () => void;
  onError: (msg: string | null) => void;
}) {
  const c = item.contact;
  const [phoneId, setPhoneId] = useState<string | null>(firstClearPhone(c)?.id ?? null);
  const [note, setNote] = useState('');
  const [pending, setPending] = useState<Pending | null>(null);
  const [when, setWhen] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const phone = c.phones.find((p) => p.id === phoneId) ?? null;

  const submit = useCallback(
    async (outcome: Outcome, extra: { callbackAt?: string; appointmentAt?: string } = {}) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      try {
        const r = await api.logOutcome(c.id, {
          outcome,
          phoneId,
          note: note.trim() || null,
          ...extra,
        });
        onError(null);
        onLogged(r.celebrate, OUTCOME_LABEL[outcome]);
      } catch (e) {
        onError(e instanceof Error ? e.message : 'Could not log the call.');
        busyRef.current = false;
        setBusy(false);
      }
    },
    [c.id, phoneId, note, onLogged, onError],
  );

  const choose = useCallback(
    (o: Outcome) => {
      if ((NEEDS_INPUT as readonly string[]).includes(o)) {
        setPending(o as Pending);
        setWhen('');
      } else {
        void submit(o);
      }
    },
    [submit],
  );

  // 1–9 log outcomes, Escape cancels a pending choice. Ignored while typing in a field.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      if (e.key === 'Escape' && pending) {
        setPending(null);
        return;
      }
      const n = Number(e.key);
      if (!Number.isInteger(n) || n < 1 || n > OUTCOMES.length || pending) return;
      e.preventDefault();
      choose(OUTCOMES[n - 1] as Outcome);
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [choose, pending]);

  function confirmPending(e: FormEvent) {
    e.preventDefault();
    if (!pending) return;
    const iso = when ? new Date(when).toISOString() : undefined;
    if (pending === 'call_back_later') void submit(pending, { callbackAt: iso });
    else if (pending === 'appointment_set') void submit(pending, { appointmentAt: iso });
    else void submit(pending);
  }

  const range =
    c.trueValueLow != null && c.trueValueHigh != null
      ? `${money(c.trueValueLow)} – ${money(c.trueValueHigh)}`
      : null;

  return (
    <article
      aria-label={`Call ${displayName(c)}`}
      className="rounded-xl bg-white ring-1 ring-gray-200 dark:bg-gray-900 dark:ring-gray-800"
    >
      <div className="border-b border-gray-200 p-5 dark:border-gray-800">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium tracking-wide text-accent-700 uppercase dark:text-accent-500">
              {BUCKET_LABEL[item.bucket]}
            </p>
            <h2 className="mt-1 text-2xl font-semibold tracking-tight">
              <Link to={`/contacts/${c.id}`} className="hover:underline">
                {displayName(c)}
              </Link>
            </h2>
            {c.propertyAddress && (
              <p className="text-sm text-gray-600 dark:text-gray-400">
                {c.propertyAddress}
                {c.city ? `, ${c.city}` : ''}
              </p>
            )}
            <Flags c={c} />
          </div>
          <dl className="grid grid-cols-3 gap-x-5 gap-y-1 text-sm">
            <Stat
              label="List price"
              value={c.lastListPrice != null ? money(c.lastListPrice) : '—'}
            />
            <Stat label="DOM" value={c.dom != null ? String(c.dom) : '—'} />
            <Stat
              label="Price drops"
              value={c.priceDropCount != null ? String(c.priceDropCount) : '—'}
            />
          </dl>
        </div>
      </div>

      <div className="grid gap-5 p-5 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-4">
          <div className="rounded-lg bg-accent-50 p-4 dark:bg-gray-950">
            <p className="text-xs font-medium tracking-wide text-accent-700 uppercase dark:text-accent-500">
              Opener
            </p>
            <p className="mt-1 text-lg leading-snug">
              {c.opener ?? (
                <span className="text-gray-500">
                  No opener written yet.{' '}
                  <Link to={`/contacts/${c.id}`} className="underline">
                    Add one on the contact
                  </Link>
                  .
                </span>
              )}
            </p>
          </div>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <Detail label="Why it failed" value={c.whyItFailed} />
            <Detail label="Value-add angle" value={c.valueAddAngle} />
            <Detail label="True value range" value={range} />
            <Detail label="Owner of record" value={c.ownerOfRecord} />
            <Detail
              label="Last outcome"
              value={
                item.lastOutcome
                  ? `${OUTCOME_LABEL[item.lastOutcome]}, ${relativeTime(item.lastOutcomeAt, timeZone)}`
                  : 'Not called yet'
              }
            />
            <Detail
              label="Attempts"
              value={`${c.attemptCount}${c.nextFollowUpAt ? ` · follow-up was ${dateTime(c.nextFollowUpAt, timeZone)}` : ''}`}
            />
          </dl>
        </div>

        <div className="space-y-3">
          {phone && (
            <a
              href={`tel:${phone.number}`}
              className="flex min-h-14 items-center justify-center rounded-xl bg-accent-600 px-4 text-lg font-semibold text-white hover:bg-accent-700"
            >
              Call {formatPhone(phone.number)}
            </a>
          )}
          {phone && !phone.dncChecked && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200 dark:bg-amber-950 dark:text-amber-200 dark:ring-amber-900">
              This number isn't marked as checked against the Do Not Call lists.
            </p>
          )}
          <PhonePicker phones={c.phones} value={phoneId} onChange={setPhoneId} />
        </div>
      </div>

      <div className="border-t border-gray-200 p-5 dark:border-gray-800">
        <label className="mb-3 block">
          <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">
            Note (optional, saved with the outcome)
          </span>
          <input
            className={inputClass}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
          />
        </label>

        {pending ? (
          <form
            onSubmit={confirmPending}
            className="flex flex-wrap items-end gap-3 rounded-lg bg-gray-50 p-4 dark:bg-gray-950"
          >
            {pending === 'do_not_call' ? (
              <p className="text-sm">
                Add every number for {displayName(c)} to the internal do-not-call list and stop
                contacting them? Numbers on that list stay blocked for good.
              </p>
            ) : (
              <label className="block">
                <span className="mb-1 block text-sm font-medium">
                  {pending === 'call_back_later' ? 'Call back at' : 'Appointment at (optional)'}
                </span>
                <input
                  type="datetime-local"
                  required={pending === 'call_back_later'}
                  className={`${inputClass} w-60!`}
                  value={when}
                  onChange={(e) => setWhen(e.target.value)}
                  autoFocus
                />
              </label>
            )}
            <Button
              type="submit"
              variant={pending === 'do_not_call' ? 'danger' : 'primary'}
              disabled={busy || (pending === 'call_back_later' && !when)}
              autoFocus={pending === 'do_not_call'}
            >
              {pending === 'do_not_call' ? 'Yes, do not call' : `Log ${OUTCOME_LABEL[pending]}`}
            </Button>
            <Button variant="ghost" onClick={() => setPending(null)}>
              Cancel
            </Button>
          </form>
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {OUTCOMES.map((o, i) => (
              <Button
                key={o}
                variant={
                  o === 'do_not_call' ? 'danger' : o === 'appointment_set' ? 'primary' : 'secondary'
                }
                disabled={busy || !phone}
                onClick={() => choose(o)}
                aria-keyshortcuts={String(i + 1)}
                className="justify-start!"
              >
                <kbd className="rounded bg-black/5 px-1.5 font-mono text-xs dark:bg-white/10">
                  {i + 1}
                </kbd>
                {OUTCOME_LABEL[o]}
              </Button>
            ))}
          </div>
        )}
        <div className="mt-3 flex justify-end">
          <Button variant="ghost" onClick={onSkip} disabled={busy}>
            Skip for now
          </Button>
        </div>
      </div>
    </article>
  );
}

function Flags({ c }: { c: Contact }) {
  const flags = [
    isAbsentee(c) && 'Absentee owner',
    c.isLLC && 'LLC owner',
    c.homestead === true && 'Homestead',
  ].filter(Boolean) as string[];
  if (flags.length === 0) return null;
  return (
    <ul className="mt-2 flex flex-wrap gap-1">
      {flags.map((f) => (
        <li
          key={f}
          className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700 dark:bg-gray-800 dark:text-gray-300"
        >
          {f}
        </li>
      ))}
    </ul>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-gray-500 dark:text-gray-400">{label}</dt>
      <dd className="font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <dt className="text-xs font-medium text-gray-500 dark:text-gray-400">{label}</dt>
      <dd className="mt-0.5">{value ?? '—'}</dd>
    </div>
  );
}

function PhonePicker({
  phones,
  value,
  onChange,
}: {
  phones: Phone[];
  value: string | null;
  onChange: (id: string) => void;
}) {
  if (phones.length <= 1) return null;
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-medium text-gray-700 dark:text-gray-300">
        Number dialed
      </legend>
      <ul className="space-y-1 text-sm">
        {phones.map((p) => {
          const blocked = p.internalDnc;
          return (
            <li key={p.id}>
              <label
                className={`flex min-h-9 items-center gap-2 ${blocked ? 'text-gray-400 line-through' : ''}`}
              >
                <input
                  type="radio"
                  name="phone"
                  checked={value === p.id}
                  disabled={blocked}
                  onChange={() => onChange(p.id)}
                />
                <span className="tabular-nums">{formatPhone(p.number)}</span>
                <span className="text-xs text-gray-500">
                  {p.label}
                  {blocked && ' · do not call'}
                  {!blocked &&
                    p.label !== WRONG_NUMBER_LABEL &&
                    !p.dncChecked &&
                    ' · DNC not checked'}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}
