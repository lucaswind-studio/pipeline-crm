import { useCallback, useEffect, useMemo, useState, type DragEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  BOARD_LINES,
  BOARD_LINE_LABEL,
  BOARD_LINE_STAGE,
  STAGE_TAG,
  boardLine,
  buildBoard,
  type BoardLine,
} from '../../shared/board.ts';
import type { ContactSummary } from '../../shared/types.ts';
import { api } from '../api.ts';
import { useApp } from '../AppContext.tsx';
import { Banner, PageHeader } from '../components/ui.tsx';
import { Toast } from '../components/Toast.tsx';

const dayFormatters = new Map<string, Intl.DateTimeFormat>();
/** "Dec 16". Cached: the board can show hundreds of cards. */
function monthDay(iso: string, timeZone: string): string {
  let f = dayFormatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone, month: 'short', day: 'numeric' });
    dayFormatters.set(timeZone, f);
  }
  return f.format(new Date(iso));
}

type Outreach = 'email_sent' | 'letter_sent';
const OUTREACH_LABEL: Record<Outreach, string> = {
  email_sent: 'Email',
  letter_sent: 'Letter',
};
const OUTREACH_BUTTON: Record<Outreach, string> = {
  email_sent: 'Emailed',
  letter_sent: 'Mailed',
};
const OUTREACH_NAME: Record<Outreach, string> = {
  email_sent: 'Emailed',
  letter_sent: 'Mailed letter',
};

/** Cards shown per line before "Show more"; the Contacted line can hold thousands. */
const PAGE = 50;

const LINE_TOAST: Record<BoardLine, string> = {
  to_contact: 'Moved back to Not contacted.',
  contacted: 'Moved to Contacted.',
  conversation: 'Moved to Conversation.',
  appointment: 'Moved to Appointment.',
  on_market: 'On the market. Nice work.',
  sold: 'Sold! Add the commission under Deals & Income.',
};

export function BoardScreen() {
  const { settings, bumpData } = useApp();
  const tz = settings?.timezone ?? 'America/New_York';
  const [contacts, setContacts] = useState<ContactSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<Record<BoardLine, number>>(
    () => Object.fromEntries(BOARD_LINES.map((l) => [l, PAGE])) as Record<BoardLine, number>,
  );
  const [over, setOver] = useState<BoardLine | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const clearToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    let live = true;
    api
      .contacts({ type: 'expired' })
      .then((c) => live && setContacts(c))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : 'Could not load.'));
    return () => {
      live = false;
    };
  }, []);

  const board = useMemo(() => buildBoard(contacts ?? []), [contacts]);

  async function move(id: string, line: BoardLine) {
    const before = contacts;
    const c = before?.find((x) => x.id === id);
    if (!before || !c || boardLine(c) === line) return;
    const stage = BOARD_LINE_STAGE[line];
    // Move the card right away; put it back if the save fails.
    setContacts(before.map((x) => (x.id === id ? { ...x, stage } : x)));
    try {
      await api.updateContact(id, { stage });
      setError(null);
      setToast(LINE_TOAST[line]);
      bumpData();
    } catch (e) {
      setContacts(before);
      setError(e instanceof Error ? e.message : 'Could not move that card.');
    }
  }

  /** Log an email or letter: it counts as contacting the property, so a new card moves to Contacted. */
  async function logOutreach(id: string, kind: Outreach) {
    try {
      await api.logActivity({ contactId: id, kind });
      const now = new Date().toISOString();
      setContacts((cs) =>
        (cs ?? []).map((x) =>
          x.id === id
            ? {
                ...x,
                stage: x.stage === 'New' || x.stage === 'Prep' ? 'Attempting' : x.stage,
                lastContactedAt: now,
              }
            : x,
        ),
      );
      setError(null);
      setToast(`${OUTREACH_LABEL[kind]} logged.`);
      bumpData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not log that.');
    }
  }

  function onDrop(e: DragEvent, line: BoardLine) {
    e.preventDefault();
    setOver(null);
    const id = e.dataTransfer.getData('text/plain');
    if (id) void move(id, line);
  }

  return (
    <div>
      <PageHeader title="Pipeline board" />
      <p className="mb-4 text-sm text-gray-600 dark:text-gray-400">
        Every expired listing, from not contacted yet to sold. Press Emailed or Mailed (a letter)
        when you reach out without calling, and the card moves to Contacted. Drag a card to another
        line, or use its Move menu. Cards also move on their own when you log a call, a
        conversation, an appointment, or a closed listing deal.
      </p>
      {error && (
        <div className="mb-4">
          <Banner tone="error">{error}</Banner>
        </div>
      )}
      {!contacts && !error && <p className="text-sm text-gray-600 dark:text-gray-400">Loading…</p>}
      {contacts && (
        <>
          <div className="-mx-5 overflow-x-auto px-5 pb-2 md:mx-0 md:px-0">
            <div className="grid min-w-[66rem] grid-cols-6 gap-3">
              {BOARD_LINES.map((line) => {
                const cards = board.lines[line];
                const headingId = `line-${line}`;
                return (
                  <section
                    key={line}
                    aria-labelledby={headingId}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      if (over !== line) setOver(line);
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null);
                    }}
                    onDrop={(e) => onDrop(e, line)}
                    className={`flex min-h-64 flex-col rounded-xl p-2 ring-1 ${
                      over === line
                        ? 'bg-accent-50 ring-accent-600 dark:bg-gray-800'
                        : 'bg-gray-50 ring-gray-200 dark:bg-gray-900 dark:ring-gray-800'
                    }`}
                  >
                    <h2
                      id={headingId}
                      className="flex items-baseline justify-between px-1 pt-1 pb-2 text-sm font-semibold"
                    >
                      {BOARD_LINE_LABEL[line]}
                      <span className="text-xs font-medium text-gray-600 dark:text-gray-400">
                        {cards.length}
                      </span>
                    </h2>
                    {cards.length === 0 && (
                      <p className="px-1 text-xs text-gray-600 dark:text-gray-400">
                        Nothing here yet.
                      </p>
                    )}
                    <ul className="flex flex-col gap-2">
                      {cards.slice(0, shown[line]).map((c) => (
                        <BoardCard
                          key={c.id}
                          c={c}
                          line={line}
                          tz={tz}
                          onMove={move}
                          onOutreach={logOutreach}
                        />
                      ))}
                    </ul>
                    {cards.length > shown[line] && (
                      <button
                        type="button"
                        onClick={() => setShown((s) => ({ ...s, [line]: s[line] + PAGE }))}
                        className="mt-2 min-h-11 rounded-lg text-sm font-medium text-accent-700 hover:bg-white dark:text-accent-500 dark:hover:bg-gray-800"
                      >
                        Show {Math.min(PAGE, cards.length - shown[line])} more
                      </button>
                    )}
                  </section>
                );
              })}
            </div>
          </div>
          <p className="mt-3 text-xs text-gray-600 dark:text-gray-400">
            Not on the board: {board.closedOut} dead or do not contact. Buyers and sphere contacts
            stay on the Contacts screen.
          </p>
        </>
      )}
      <Toast text={toast} onDone={clearToast} />
    </div>
  );
}

function BoardCard({
  c,
  line,
  tz,
  onMove,
  onOutreach,
}: {
  c: ContactSummary;
  line: BoardLine;
  tz: string;
  onMove: (id: string, line: BoardLine) => Promise<void>;
  onOutreach: (id: string, kind: Outreach) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const name = `${c.firstName} ${c.lastName}`.trim() || c.ownerOfRecord || 'Unnamed';
  const title = c.propertyAddress || name;
  const tag = STAGE_TAG[c.stage];
  return (
    <li
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', c.id);
        e.dataTransfer.effectAllowed = 'move';
      }}
      className="cursor-grab rounded-lg bg-white p-3 text-sm shadow-sm ring-1 ring-gray-200 active:cursor-grabbing dark:bg-gray-950 dark:ring-gray-800"
    >
      <Link
        to={`/contacts/${encodeURIComponent(c.id)}`}
        className="block font-medium break-words hover:underline"
        draggable={false}
      >
        {title}
      </Link>
      {c.propertyAddress && (
        <div className="mt-0.5 break-words text-gray-600 dark:text-gray-400">{name}</div>
      )}
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-600 dark:text-gray-400">
        {c.city && <span>{c.city}</span>}
        {c.lastContactedAt && <span>Last contact {monthDay(c.lastContactedAt, tz)}</span>}
        {tag && (
          <span className="rounded bg-accent-50 px-1.5 py-0.5 font-medium text-accent-700 dark:bg-gray-800 dark:text-accent-500">
            {tag}
          </span>
        )}
      </div>
      {(line === 'to_contact' || line === 'contacted') && (
        <div className="mt-2 grid grid-cols-2 gap-1">
          {(Object.keys(OUTREACH_LABEL) as Outreach[]).map((k) => (
            <button
              key={k}
              type="button"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void onOutreach(c.id, k).finally(() => setBusy(false));
              }}
              aria-label={`${OUTREACH_NAME[k]}: ${title}`}
              title={OUTREACH_NAME[k]}
              className="min-h-9 rounded-md px-1 text-xs font-medium text-accent-700 ring-1 ring-accent-600 hover:bg-accent-50 disabled:opacity-50 dark:text-accent-500 dark:hover:bg-gray-800"
            >
              {OUTREACH_BUTTON[k]}
            </button>
          ))}
        </div>
      )}
      <label className="mt-2 block">
        <select
          value={line}
          onChange={(e) => void onMove(c.id, e.target.value as BoardLine)}
          aria-label={`Move ${title} to`}
          title="Move to another line"
          className="min-h-9 w-full rounded-md border border-gray-300 bg-white px-2 text-xs text-gray-800 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100"
        >
          {BOARD_LINES.map((l) => (
            <option key={l} value={l}>
              {BOARD_LINE_LABEL[l]}
            </option>
          ))}
        </select>
      </label>
    </li>
  );
}
