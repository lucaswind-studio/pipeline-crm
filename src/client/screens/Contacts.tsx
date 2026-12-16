import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { ContactSummary, ContactType } from '../../shared/types.ts';
import { CONTACT_TYPES, STAGES_BY_TYPE } from '../../shared/types.ts';
import { TYPE_LABEL } from '../../shared/labels.ts';
import { formatPhone } from '../../shared/phone.ts';
import { api } from '../api.ts';
import { useApp } from '../AppContext.tsx';
import { Banner, PageHeader, inputClass } from '../components/ui.tsx';
import { shortDate } from '../format.ts';

const ROW_HEIGHT = 64;

export function ContactsScreen() {
  const { settings, dataVersion } = useApp();
  const tz = settings?.timezone ?? 'America/New_York';
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const type = (params.get('type') ?? '') as ContactType | '';
  const stage = params.get('stage') ?? '';
  const archived = params.get('archived') === '1';

  const [text, setText] = useState(q);
  const [rows, setRows] = useState<ContactSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  function setParam(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key === 'type') next.delete('stage');
    setParams(next, { replace: true });
  }

  // Debounce typing into the URL so search survives Back navigation.
  useEffect(() => {
    if (text === q) return;
    const t = setTimeout(() => {
      const next = new URLSearchParams(params);
      if (text) next.set('q', text);
      else next.delete('q');
      setParams(next, { replace: true });
    }, 200);
    return () => clearTimeout(t);
  }, [text, q, params, setParams]);

  useEffect(() => {
    let live = true;
    api
      .contacts({ q, type: type || undefined, stage: stage || undefined, archived })
      .then((r) => {
        if (!live) return;
        setRows(r);
        setError(null);
      })
      .catch((e: unknown) => {
        if (live) setError(e instanceof Error ? e.message : 'Could not load contacts.');
      });
    return () => {
      live = false;
    };
  }, [q, type, stage, archived, dataVersion]);

  const scrollRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line react-hooks/incompatible-library -- TanStack Virtual is the virtualizer named in the plan
  const virtualizer = useVirtualizer({
    count: rows?.length ?? 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
  });

  return (
    <>
      <PageHeader title="Contacts" />
      <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_auto_auto_auto]">
        <input
          type="search"
          aria-label="Search contacts"
          placeholder="Search name, address, owner, MLS #, phone, email"
          className={inputClass}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <select
          aria-label="Type"
          className={inputClass}
          value={type}
          onChange={(e) => setParam('type', e.target.value)}
        >
          <option value="">All types</option>
          {CONTACT_TYPES.map((t) => (
            <option key={t} value={t}>
              {TYPE_LABEL[t]}
            </option>
          ))}
        </select>
        <select
          aria-label="Stage"
          className={inputClass}
          value={stage}
          onChange={(e) => setParam('stage', e.target.value)}
          disabled={!type}
          title={type ? undefined : 'Pick a type first'}
        >
          <option value="">All stages</option>
          {type &&
            STAGES_BY_TYPE[type].map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
        </select>
        <label className="flex min-h-11 items-center gap-2 px-2 text-sm">
          <input
            type="checkbox"
            className="size-5 accent-accent-600"
            checked={archived}
            onChange={(e) => setParam('archived', e.target.checked ? '1' : '')}
          />
          Archived
        </label>
      </div>

      {error && <Banner tone="error">{error}</Banner>}
      <p className="mb-2 text-sm text-gray-500 dark:text-gray-400" aria-live="polite">
        {rows === null
          ? 'Loading…'
          : `${rows.length.toLocaleString()} ${rows.length === 1 ? 'contact' : 'contacts'}`}
      </p>

      <div
        ref={scrollRef}
        className="h-[calc(100vh-260px)] min-h-80 overflow-auto rounded-xl bg-white ring-1 ring-gray-200 dark:bg-gray-900 dark:ring-gray-800"
      >
        {rows?.length === 0 && (
          <p className="p-8 text-center text-sm text-gray-500 dark:text-gray-400">
            No contacts match. Press{' '}
            <kbd className="rounded bg-gray-100 px-1 dark:bg-gray-800">N</kbd> to add one.
          </p>
        )}
        <ul
          role="list"
          aria-label="Contacts"
          style={{ height: virtualizer.getTotalSize(), position: 'relative' }}
        >
          {virtualizer.getVirtualItems().map((v) => {
            const c = rows?.[v.index];
            if (!c) return null;
            return (
              <li
                key={c.id}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  height: v.size,
                  transform: `translateY(${v.start}px)`,
                }}
                className="border-b border-gray-100 dark:border-gray-800"
              >
                <ContactRow c={c} tz={tz} />
              </li>
            );
          })}
        </ul>
      </div>
    </>
  );
}

function ContactRow({ c, tz }: { c: ContactSummary; tz: string }) {
  const name =
    `${c.firstName} ${c.lastName}`.trim() ||
    c.ownerOfRecord ||
    c.propertyAddress ||
    'Unnamed contact';
  const where = [c.propertyAddress, c.city].filter(Boolean).join(', ');
  return (
    <Link
      to={`/contacts/${c.id}`}
      className="grid h-full grid-cols-[1fr_auto] items-center gap-4 px-4 hover:bg-gray-50 sm:grid-cols-[2fr_1fr_1fr_auto] dark:hover:bg-gray-800/50"
    >
      <span className="min-w-0">
        <span className="block truncate font-medium">
          {name}
          {c.offLimits && (
            <span className="ml-2 rounded bg-red-50 px-1.5 py-0.5 text-xs font-medium text-red-700 dark:bg-red-950 dark:text-red-300">
              Off-limits
            </span>
          )}
          {c.isDemo && <span className="ml-2 text-xs text-gray-500">demo</span>}
        </span>
        <span className="block truncate text-sm text-gray-500 dark:text-gray-400">
          {where || ' '}
        </span>
      </span>
      <span className="hidden text-sm sm:block">
        <span className="block">{TYPE_LABEL[c.type]}</span>
        <span className="block text-gray-500 dark:text-gray-400">{c.stage}</span>
      </span>
      <span className="hidden text-sm tabular-nums sm:block">
        {c.primaryPhone ? formatPhone(c.primaryPhone) : '—'}
      </span>
      <span className="text-right text-xs text-gray-500 dark:text-gray-400">
        Last contact
        <span className="block">{shortDate(c.lastContactedAt, tz)}</span>
      </span>
    </Link>
  );
}
