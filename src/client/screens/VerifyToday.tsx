import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { MlsStatus } from '../../shared/types.ts';
import { MLS_STATUSES } from '../../shared/types.ts';
import { MATRIX_HOME } from '../../shared/links.ts';
import { api, type VerifyRow } from '../api.ts';
import { useApp } from '../AppContext.tsx';
import { Banner, Button, PageHeader, inputClass } from '../components/ui.tsx';
import { shortDate } from '../format.ts';

const PAGE = 100;

export function VerifyTodayScreen() {
  const { settings, bumpData } = useApp();
  const tz = settings?.timezone ?? 'America/New_York';
  const [rows, setRows] = useState<VerifyRow[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<{ tone: 'info' | 'warn' | 'error'; text: string } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  // Rendering thousands of rows at once is slow; show a page at a time.
  const [shown, setShown] = useState(PAGE);

  const load = useCallback(async () => {
    const r = await api.verifyToday();
    setRows(r);
    setSelected((s) => new Set([...s].filter((id) => r.some((x) => x.id === id))));
  }, []);

  useEffect(() => {
    let live = true;
    api
      .verifyToday()
      .then((r) => live && setRows(r))
      .catch(
        (e: unknown) =>
          live &&
          setNotice({ tone: 'error', text: e instanceof Error ? e.message : 'Could not load.' }),
      );
    return () => {
      live = false;
    };
  }, []);

  async function apply(ids: string[], status: MlsStatus) {
    if (ids.length === 0) return;
    setBusy(true);
    try {
      const r = await api.verifyBulk(ids, status);
      setNotice(
        r.suggestFollowUpOn
          ? {
              tone: 'warn',
              text: `Marked ${r.updated} as ${status}: represented, so they stay out of the queue. Open each to set a follow-up for ${r.suggestFollowUpOn}.`,
            }
          : { tone: 'info', text: `Verified ${r.updated} as ${status} for today.` },
      );
      await load();
      bumpData();
    } catch (e) {
      setNotice({ tone: 'error', text: e instanceof Error ? e.message : 'Could not save.' });
    } finally {
      setBusy(false);
    }
  }

  const all = rows ?? [];
  const allSelected = all.length > 0 && all.every((r) => selected.has(r.id));
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <>
      <PageHeader title="Verify today">
        <a
          href={MATRIX_HOME}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center rounded-lg px-4 text-sm font-medium text-accent-700 ring-1 ring-gray-300 hover:bg-gray-50 dark:text-accent-500 dark:ring-gray-700 dark:hover:bg-gray-800"
        >
          Open Matrix ↗
        </a>
      </PageHeader>
      <p className="mb-4 text-sm text-gray-600 dark:text-gray-400">
        Check each listing's status in Matrix, then mark it here. A check counts until midnight
        tonight. Active, Pending, Temporarily Off-Market and Withdrawn Conditional mean the owner is
        represented: do not solicit.
      </p>
      <div className="space-y-4">
        {notice && <Banner tone={notice.tone}>{notice.text}</Banner>}

        <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 rounded-xl bg-white p-3 ring-1 ring-gray-200 dark:bg-gray-900 dark:ring-gray-800">
          <label className="flex min-h-11 items-center gap-2 px-1 text-sm">
            <input
              type="checkbox"
              className="size-5 accent-accent-600"
              checked={allSelected}
              onChange={() => setSelected(allSelected ? new Set() : new Set(all.map((r) => r.id)))}
            />
            {selected.size ? `${selected.size} selected` : 'Select all'}
          </label>
          <Button
            variant="primary"
            disabled={busy || !selected.size}
            onClick={() => void apply([...selected], 'Expired')}
          >
            Still Expired
          </Button>
          <Button
            disabled={busy || !selected.size}
            onClick={() => void apply([...selected], 'Canceled')}
          >
            Still Canceled
          </Button>
          <span className="ml-auto text-sm text-gray-500 dark:text-gray-400" aria-live="polite">
            {rows === null ? 'Loading…' : `${all.length} need today's check`}
          </span>
        </div>

        {rows?.length === 0 && (
          <p className="rounded-xl bg-white p-8 text-center text-sm text-gray-500 ring-1 ring-gray-200 dark:bg-gray-900 dark:ring-gray-800">
            Every expired contact in a calling stage is verified for today.
          </p>
        )}

        <ul className="divide-y divide-gray-100 rounded-xl bg-white ring-1 ring-gray-200 dark:divide-gray-800 dark:bg-gray-900 dark:ring-gray-800">
          {all.slice(0, shown).map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 px-3 py-3">
              <input
                type="checkbox"
                aria-label={`Select ${r.name}`}
                className="size-5 accent-accent-600"
                checked={selected.has(r.id)}
                onChange={() => toggle(r.id)}
              />
              <div className="min-w-48 flex-1">
                <Link to={`/contacts/${r.id}`} className="font-medium hover:underline">
                  {r.name}
                </Link>
                <span className="block text-sm text-gray-500 dark:text-gray-400">
                  {[r.propertyAddress, r.city].filter(Boolean).join(', ') || 'No address'}
                  {r.mlsNumber && ` · MLS ${r.mlsNumber}`}
                </span>
                <span className="block text-xs text-gray-500 dark:text-gray-400">
                  Last known: {r.mlsStatus ?? 'unknown'}
                  {r.mlsStatusCheckedAt &&
                    `, checked ${shortDate(r.mlsStatusCheckedAt, tz)}`} · {r.stage}
                </span>
                {r.otherBlocks.length > 0 && (
                  <span className="mt-1 flex flex-wrap gap-1">
                    {r.otherBlocks.map((b) => (
                      <span
                        key={b}
                        className="rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-800 dark:bg-amber-950 dark:text-amber-200"
                      >
                        Also: {b}
                      </span>
                    ))}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button disabled={busy} onClick={() => void apply([r.id], 'Expired')}>
                  Expired
                </Button>
                <Button disabled={busy} onClick={() => void apply([r.id], 'Canceled')}>
                  Canceled
                </Button>
                <select
                  aria-label={`Status changed for ${r.name}`}
                  className={`${inputClass} w-40!`}
                  value=""
                  disabled={busy}
                  onChange={(e) =>
                    e.target.value && void apply([r.id], e.target.value as MlsStatus)
                  }
                >
                  <option value="">Changed…</option>
                  {MLS_STATUSES.filter((x) => x !== 'Expired' && x !== 'Canceled').map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </div>
            </li>
          ))}
        </ul>
        {all.length > shown && (
          <div className="flex items-center justify-center gap-3">
            <span className="text-sm text-gray-500 dark:text-gray-400">
              Showing {shown} of {all.length}. Select all still covers every one.
            </span>
            <Button onClick={() => setShown((n) => n + PAGE)}>Show {PAGE} more</Button>
          </div>
        )}
      </div>
    </>
  );
}
