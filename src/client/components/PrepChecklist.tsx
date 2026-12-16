import { useEffect, useState } from 'react';
import type { Contact, MlsStatus } from '../../shared/types.ts';
import { MLS_STATUSES } from '../../shared/types.ts';
import type { Eligibility, PrepStep, StepState } from '../../shared/compliance.ts';
import { MATRIX_HOME, SKIP_GENIE_HOME, pcpaoUrl, sunbizUrl } from '../../shared/links.ts';
import { api, type SkipSummary } from '../api.ts';
import { Banner, Button, Card, inputClass } from './ui.tsx';

const ICON: Record<StepState, { mark: string; cls: string; sr: string }> = {
  done: { mark: '✓', cls: 'bg-accent-600 text-white', sr: 'Done' },
  todo: { mark: '', cls: 'ring-2 ring-gray-300 dark:ring-gray-600', sr: 'To do' },
  blocked: { mark: '!', cls: 'bg-red-600 text-white', sr: 'Blocked' },
  warn: { mark: '!', cls: 'bg-amber-400 text-gray-900', sr: 'Warning' },
  na: { mark: '–', cls: 'bg-gray-100 text-gray-400 dark:bg-gray-800', sr: 'Not needed' },
};

const linkCls =
  'inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-accent-700 ring-1 ring-gray-300 hover:bg-gray-50 dark:text-accent-500 dark:ring-gray-700 dark:hover:bg-gray-800';

export function EligibilityBanner({
  e,
  onFix,
}: {
  e: Eligibility;
  onFix?: (code: string) => void;
}) {
  if (e.eligible) return <Banner>Ready for the call queue.</Banner>;
  return (
    <div
      role="status"
      className="rounded-lg bg-white px-4 py-3 ring-1 ring-gray-200 dark:bg-gray-900 dark:ring-gray-800"
    >
      <p className="mb-2 text-sm font-medium">Not in the call queue:</p>
      <ul className="flex flex-wrap gap-2">
        {e.reasons.map((r) => (
          <li key={r.code}>
            <button
              type="button"
              onClick={() => onFix?.(r.code)}
              className="inline-flex min-h-9 items-center gap-2 rounded-full bg-red-50 px-3 text-xs font-medium text-red-800 hover:bg-red-100 dark:bg-red-950 dark:text-red-200"
            >
              {r.label}
              <span className="text-red-600 underline dark:text-red-300">{r.fix}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PrepChecklist({
  contact,
  steps,
  onChanged,
  onEdit,
}: {
  contact: Contact;
  steps: PrepStep[];
  onChanged: () => Promise<void>;
  onEdit: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [followUp, setFollowUp] = useState<string | null>(null);

  async function act(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  async function verify(status: MlsStatus) {
    await act(async () => {
      const r = await api.verifyMls(contact.id, status);
      setFollowUp(r.suggestFollowUpOn);
    });
  }

  function actions(s: PrepStep) {
    switch (s.id) {
      case 'mls':
        return (
          <div className="flex flex-wrap items-center gap-2">
            <a href={MATRIX_HOME} target="_blank" rel="noopener noreferrer" className={linkCls}>
              Matrix ↗
            </a>
            <Button disabled={busy} onClick={() => void verify('Expired')}>
              Still Expired
            </Button>
            <Button disabled={busy} onClick={() => void verify('Canceled')}>
              Still Canceled
            </Button>
            <select
              aria-label="Status changed to"
              className={`${inputClass} w-44!`}
              value=""
              disabled={busy}
              onChange={(e) => e.target.value && void verify(e.target.value as MlsStatus)}
            >
              <option value="">Status changed…</option>
              {MLS_STATUSES.filter((x) => x !== 'Expired' && x !== 'Canceled').map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </div>
        );
      case 'owner':
        return (
          <div className="flex flex-wrap gap-2">
            <a
              href={pcpaoUrl(contact)}
              target="_blank"
              rel="noopener noreferrer"
              className={linkCls}
            >
              PCPAO ↗
            </a>
            {s.state !== 'done' && <Button onClick={onEdit}>Enter owner</Button>}
          </div>
        );
      case 'llc':
        return s.state === 'na' ? null : (
          <div className="flex flex-wrap gap-2">
            <a
              href={sunbizUrl(contact)}
              target="_blank"
              rel="noopener noreferrer"
              className={linkCls}
            >
              Sunbiz ↗
            </a>
            {s.state !== 'done' && <Button onClick={onEdit}>Enter officers</Button>}
          </div>
        );
      case 'skip':
        return s.state === 'done' || s.state === 'warn' ? null : (
          <div className="flex flex-wrap items-center gap-2">
            {s.state === 'blocked' && (
              <>
                <span className="text-sm text-gray-600 dark:text-gray-400">Planned call by</span>
                <input
                  type="date"
                  aria-label="Planned call by"
                  className={`${inputClass} w-44!`}
                  defaultValue={contact.plannedCallBy ?? ''}
                  disabled={busy}
                  onChange={(e) =>
                    e.target.value &&
                    void act(() => api.updateContact(contact.id, { plannedCallBy: e.target.value }))
                  }
                />
              </>
            )}
            <a href={SKIP_GENIE_HOME} target="_blank" rel="noopener noreferrer" className={linkCls}>
              Skip Genie ↗
            </a>
            <Button
              disabled={busy || s.state === 'blocked'}
              title={
                s.state === 'blocked' ? 'Only skip owners you will call within 2 days' : undefined
              }
              onClick={() => void act(() => api.markSkipTraced(contact.id))}
            >
              Mark skip traced (uses 1 credit)
            </Button>
            <SkipCredits />
          </div>
        );
      case 'dnc':
        return null; // ticks live on each phone number below
    }
  }

  return (
    <Card title="Prep checklist">
      {error && (
        <div className="mb-4">
          <Banner tone="error">{error}</Banner>
        </div>
      )}
      {followUp && (
        <div className="mb-4">
          <Banner tone="warn">
            <span className="block">
              The owner re-listed. Pipeline won't queue them while they're represented.
            </span>
            <Button
              className="mt-2"
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  await api.updateContact(contact.id, {
                    nextFollowUpAt: new Date(`${followUp}T09:00:00`).toISOString(),
                    stage: 'Long-Term Follow-Up',
                  });
                  setFollowUp(null);
                })
              }
            >
              Follow up on {followUp}
            </Button>
          </Banner>
        </div>
      )}
      <ol className="space-y-4">
        {steps.map((s, i) => (
          <li key={s.id} className="flex gap-4">
            <span
              className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${ICON[s.state].cls}`}
            >
              <span aria-hidden="true">{ICON[s.state].mark}</span>
              <span className="sr-only">{ICON[s.state].sr}</span>
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">
                {i + 1}. {s.title}
              </p>
              <p
                className={`text-sm ${
                  s.state === 'blocked'
                    ? 'text-red-700 dark:text-red-400'
                    : s.state === 'warn'
                      ? 'text-amber-700 dark:text-amber-300'
                      : 'text-gray-600 dark:text-gray-400'
                }`}
              >
                {s.detail}
              </p>
              <div className="mt-2">{actions(s)}</div>
            </div>
          </li>
        ))}
      </ol>
      {contact.type === 'expired' && (
        <p className="mt-4 text-xs text-gray-500 dark:text-gray-400">
          Order: county owner first, LLC officers from Sunbiz, then skip trace by name (not
          address).
        </p>
      )}
    </Card>
  );
}

/** Credits used this billing cycle, so you see the cost before marking a skip. */
export function SkipCredits() {
  const [s, setS] = useState<SkipSummary | null>(null);
  useEffect(() => {
    let live = true;
    api
      .skip()
      .then((r) => live && setS(r))
      .catch(() => undefined); // informational only
    return () => {
      live = false;
    };
  }, []);
  if (!s) return null;
  return (
    <span
      className={`text-sm ${s.warn ? 'font-medium text-amber-700 dark:text-amber-400' : 'text-gray-600 dark:text-gray-400'}`}
    >
      {s.used} of {s.allowance} credits used this cycle
    </span>
  );
}
