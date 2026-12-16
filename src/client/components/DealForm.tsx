import { useState, type FormEvent } from 'react';
import type { Settings } from '../../shared/types.ts';
import { takeHome } from '../../shared/income.ts';
import { api } from '../api.ts';
import { money } from '../format.ts';
import { Banner, Button, NumberInput, inputClass } from './ui.tsx';
import { ContactPicker } from './TaskForm.tsx';

/** "$375,000 × 2.5% × 50% = $4,687.50" */
export function dealMath(d: { salePrice: number; commissionPct: number; splitPct: number }) {
  const exact = (n: number) =>
    n.toLocaleString('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
      maximumFractionDigits: 2,
    });
  return `${money(d.salePrice)} × ${d.commissionPct}% × ${d.splitPct}% = ${exact(takeHome(d))}`;
}

export function DealForm({
  settings,
  today,
  contact,
  onSaved,
}: {
  settings: Pick<Settings, 'defaultCommissionPct' | 'splitPct'>;
  today: string;
  contact?: { id: string; name: string };
  onSaved: (celebrate: boolean) => void;
}) {
  const [side, setSide] = useState<'listing' | 'buyer'>('listing');
  const [salePrice, setSalePrice] = useState(Number.NaN);
  const [commissionPct, setCommissionPct] = useState(settings.defaultCommissionPct);
  const [splitPct, setSplitPct] = useState(settings.splitPct);
  const [status, setStatus] = useState<'pending' | 'closed'>('pending');
  const [closedDate, setClosedDate] = useState(today);
  const [picked, setPicked] = useState<{ id: string; name: string } | null>(contact ?? null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const valid =
    Number.isFinite(salePrice) &&
    salePrice > 0 &&
    Number.isFinite(commissionPct) &&
    Number.isFinite(splitPct);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    try {
      const r = await api.createDeal({
        contactId: picked?.id ?? null,
        side,
        salePrice,
        commissionPct,
        splitPct,
        status,
        closedDate: status === 'closed' ? closedDate : null,
      });
      setSalePrice(Number.NaN);
      setStatus('pending');
      if (!contact) setPicked(null);
      setError(null);
      onSaved(r.celebrate);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the deal.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-3" aria-label="New deal">
      {error && <Banner tone="error">{error}</Banner>}
      <div className="grid grid-cols-2 gap-2">
        <label className="text-sm">
          <span className="mb-1 block font-medium">Side</span>
          <select
            className={inputClass}
            value={side}
            onChange={(e) => setSide(e.target.value === 'buyer' ? 'buyer' : 'listing')}
          >
            <option value="listing">Listing side</option>
            <option value="buyer">Buyer side</option>
          </select>
        </label>
        <label className="text-sm">
          <span className="mb-1 block font-medium">Sale price</span>
          <NumberInput value={salePrice} onChange={setSalePrice} min={0} step={1000} required />
        </label>
        <label className="text-sm">
          <span className="mb-1 block font-medium">Commission %</span>
          <NumberInput
            value={commissionPct}
            onChange={setCommissionPct}
            min={0}
            max={100}
            step={0.05}
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block font-medium">Your split %</span>
          <NumberInput value={splitPct} onChange={setSplitPct} min={0} max={100} step={1} />
        </label>
        <label className="text-sm">
          <span className="mb-1 block font-medium">Status</span>
          <select
            className={inputClass}
            value={status}
            onChange={(e) => setStatus(e.target.value === 'closed' ? 'closed' : 'pending')}
          >
            <option value="pending">Pending</option>
            <option value="closed">Closed</option>
          </select>
        </label>
        {status === 'closed' && (
          <label className="text-sm">
            <span className="mb-1 block font-medium">Closed on</span>
            <input
              type="date"
              className={inputClass}
              value={closedDate}
              max={today}
              onChange={(e) => setClosedDate(e.target.value)}
              required
            />
          </label>
        )}
      </div>
      {!contact && <ContactPicker value={picked} onChange={setPicked} />}
      <p className="text-sm text-gray-600 dark:text-gray-400" aria-live="polite">
        Take-home:{' '}
        <span className="font-medium text-gray-900 tabular-nums dark:text-gray-100">
          {valid ? dealMath({ salePrice, commissionPct, splitPct }) : '—'}
        </span>
      </p>
      <Button type="submit" variant="primary" disabled={busy || !valid}>
        Add deal
      </Button>
    </form>
  );
}
