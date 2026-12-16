import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { localDateOf } from '../../shared/time.ts';
import { api, type DealRow, type IncomeSummary } from '../api.ts';
import { useApp } from '../AppContext.tsx';
import { Banner, Button, Card, NumberInput, PageHeader, inputClass } from '../components/ui.tsx';
import { DealForm, dealMath } from '../components/DealForm.tsx';
import { Toast } from '../components/Toast.tsx';
import { money, shortDate } from '../format.ts';

const STATUS_LABEL = {
  pending: 'Pending',
  closed: 'Closed',
  fell_through: 'Fell through',
} as const;
const STATUS_CLS = {
  pending: 'bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
  closed: 'bg-accent-50 text-accent-700 dark:bg-gray-800 dark:text-accent-500',
  fell_through: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400',
} as const;

export function DealsScreen() {
  const { settings, bumpData } = useApp();
  const tz = settings?.timezone ?? 'America/New_York';
  const [today] = useState(() => localDateOf(new Date(), tz));
  const [data, setData] = useState<{ deals: DealRow[]; summary: IncomeSummary } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const clearToast = useCallback(() => setToast(null), []);

  const load = useCallback(async () => setData(await api.deals()), []);

  useEffect(() => {
    let live = true;
    api
      .deals()
      .then((d) => live && setData(d))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : 'Could not load.'));
    return () => {
      live = false;
    };
  }, []);

  async function saved(celebrate: boolean) {
    if (celebrate) setToast('Closed. Nice work.');
    bumpData();
    try {
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reload.');
    }
  }

  async function update(id: string, body: Parameters<typeof api.updateDeal>[1]) {
    try {
      const r = await api.updateDeal(id, body);
      setError(null);
      await saved(r.celebrate);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
    }
  }

  return (
    <>
      <PageHeader title="Deals & Income" />
      <Toast text={toast} onDone={clearToast} />
      {error && (
        <div className="mb-4">
          <Banner tone="error">{error}</Banner>
        </div>
      )}
      {data && <Summary s={data.summary} />}
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_22rem]">
        <section aria-label="Deals">
          {data === null ? (
            <p className="text-sm text-gray-500">Loading…</p>
          ) : data.deals.length === 0 ? (
            <p className="rounded-xl bg-white p-5 text-sm text-gray-500 ring-1 ring-gray-200 dark:bg-gray-900 dark:ring-gray-800">
              No deals yet. Add one when a contract is signed; it counts as income once it closes.
            </p>
          ) : (
            <ul className="space-y-3">
              {data.deals.map((d) => (
                <DealItem
                  key={d.id}
                  d={d}
                  today={today}
                  timeZone={tz}
                  onUpdate={(body) => void update(d.id, body)}
                />
              ))}
            </ul>
          )}
        </section>
        {settings && (
          <Card title="New deal">
            <DealForm settings={settings} today={today} onSaved={(c) => void saved(c)} />
          </Card>
        )}
      </div>
    </>
  );
}

function Summary({ s }: { s: IncomeSummary }) {
  const pct = (a: number, b: number) => (b > 0 ? Math.min(100, (a / b) * 100) : 0);
  const q = `Q${s.quarter + 1}`;
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <Tile
        label={`${s.year} closed take-home`}
        value={money(s.ytd)}
        sub={`of ${money(s.yearlyGoal)} yearly goal${s.goalYear !== s.year ? ` (pace target for ${s.goalYear})` : ''}`}
        bar={pct(s.ytd, s.yearlyGoal)}
        barLabel={`${s.year} take-home toward yearly goal`}
      />
      <Tile
        label={`${q} closed`}
        value={money(s.quarterClosed)}
        sub={`of ${money(s.quarterTarget)} ${q} target`}
        bar={pct(s.quarterClosed, s.quarterTarget)}
        barLabel={`${q} take-home toward target`}
      />
      <Tile
        label="Pending (not counted)"
        value={money(s.pending)}
        sub={`${s.pendingCount} pending ${s.pendingCount === 1 ? 'deal' : 'deals'}`}
        muted
      />
    </div>
  );
}

function Tile({
  label,
  value,
  sub,
  bar,
  barLabel,
  muted = false,
}: {
  label: string;
  value: string;
  sub: string;
  bar?: number;
  barLabel?: string;
  muted?: boolean;
}) {
  return (
    <div className="rounded-xl bg-white p-5 ring-1 ring-gray-200 dark:bg-gray-900 dark:ring-gray-800">
      <p className="text-sm text-gray-600 dark:text-gray-400">{label}</p>
      <p
        className={`mt-1 text-2xl font-semibold tabular-nums ${muted ? 'text-gray-500 dark:text-gray-400' : ''}`}
      >
        {value}
      </p>
      {bar !== undefined && (
        <div
          role="progressbar"
          aria-label={barLabel}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(bar)}
          className="mt-2 h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800"
        >
          <div className="h-full bg-accent-600" style={{ width: `${bar}%` }} />
        </div>
      )}
      <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">{sub}</p>
    </div>
  );
}

function DealItem({
  d,
  today,
  timeZone,
  onUpdate,
}: {
  d: DealRow;
  today: string;
  timeZone: string;
  onUpdate: (body: Parameters<typeof api.updateDeal>[1]) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [closing, setClosing] = useState(false);
  const [closedDate, setClosedDate] = useState(today);
  const [price, setPrice] = useState(d.salePrice);
  const [comm, setComm] = useState(d.commissionPct);
  const [split, setSplit] = useState(d.splitPct);
  const sideLabel = d.side === 'buyer' ? 'Buyer side' : 'Listing side';

  return (
    <li className="rounded-xl bg-white p-5 ring-1 ring-gray-200 dark:bg-gray-900 dark:ring-gray-800">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-medium">
            {d.contactId && d.contactName ? (
              <Link to={`/contacts/${d.contactId}`} className="hover:underline">
                {d.contactName}
              </Link>
            ) : (
              'No contact linked'
            )}
            <span className="ml-2 text-sm font-normal text-gray-500">{sideLabel}</span>
          </p>
          <p className="mt-1 text-sm text-gray-600 tabular-nums dark:text-gray-400">
            {dealMath(d)}
          </p>
          {d.status === 'closed' && d.closedDate && (
            <p className="mt-0.5 text-xs text-gray-500">
              Closed {shortDate(d.closedDate, timeZone)}
            </p>
          )}
        </div>
        <div className="text-right">
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_CLS[d.status]}`}>
            {STATUS_LABEL[d.status]}
          </span>
          <p
            className={`mt-1 text-xl font-semibold tabular-nums ${d.status === 'closed' ? '' : 'text-gray-500 dark:text-gray-400'}`}
          >
            {money(d.takeHome)}
          </p>
        </div>
      </div>

      {editing ? (
        <form
          className="mt-4 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            onUpdate({ salePrice: price, commissionPct: comm, splitPct: split });
            setEditing(false);
          }}
        >
          <label className="w-40 text-sm">
            Sale price
            <NumberInput value={price} onChange={setPrice} min={0} />
          </label>
          <label className="w-28 text-sm">
            Commission %
            <NumberInput value={comm} onChange={setComm} min={0} max={100} step={0.05} />
          </label>
          <label className="w-28 text-sm">
            Split %
            <NumberInput value={split} onChange={setSplit} min={0} max={100} />
          </label>
          <Button type="submit" variant="primary">
            Save
          </Button>
          <Button variant="ghost" onClick={() => setEditing(false)}>
            Cancel
          </Button>
        </form>
      ) : closing ? (
        <form
          className="mt-4 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            onUpdate({ status: 'closed', closedDate });
            setClosing(false);
          }}
        >
          <label className="text-sm">
            Closed on
            <input
              type="date"
              className={`${inputClass} w-44!`}
              value={closedDate}
              max={today}
              onChange={(e) => setClosedDate(e.target.value)}
              required
            />
          </label>
          <Button type="submit" variant="primary">
            Mark closed
          </Button>
          <Button variant="ghost" onClick={() => setClosing(false)}>
            Cancel
          </Button>
        </form>
      ) : (
        <div className="mt-4 flex flex-wrap gap-2">
          {d.status === 'pending' && (
            <>
              <Button variant="primary" onClick={() => setClosing(true)}>
                Mark closed…
              </Button>
              <Button onClick={() => onUpdate({ status: 'fell_through' })}>Fell through</Button>
            </>
          )}
          {d.status !== 'pending' && (
            <Button onClick={() => onUpdate({ status: 'pending' })}>Back to pending</Button>
          )}
          <Button variant="ghost" onClick={() => setEditing(true)}>
            Edit numbers
          </Button>
        </div>
      )}
    </li>
  );
}
