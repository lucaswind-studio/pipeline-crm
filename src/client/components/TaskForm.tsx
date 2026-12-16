import { useEffect, useState, type FormEvent } from 'react';
import type { ContactSummary } from '../../shared/types.ts';
import { displayName } from '../../shared/contact.ts';
import { api, type TaskInput } from '../api.ts';
import { Banner, Button, inputClass } from './ui.tsx';

type Freq = NonNullable<TaskInput['recurrence']>['freq'] | '';

export function TaskForm({
  today,
  contact,
  onSaved,
}: {
  today: string;
  /** Fixed contact link (contact screen). Omit to let the user pick one. */
  contact?: { id: string; name: string };
  onSaved: () => void;
}) {
  const [title, setTitle] = useState('');
  const [dueDate, setDueDate] = useState(today);
  const [dueTime, setDueTime] = useState('');
  const [priority, setPriority] = useState<'low' | 'normal' | 'high'>('normal');
  const [freq, setFreq] = useState<Freq>('');
  const [interval, setInterval] = useState(1);
  const [picked, setPicked] = useState<{ id: string; name: string } | null>(contact ?? null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.createTask({
        title,
        dueDate,
        dueTime: dueTime || null,
        priority,
        contactId: picked?.id ?? null,
        recurrence: freq ? { freq, interval: Math.max(1, interval) } : null,
      });
      setTitle('');
      setDueTime('');
      setFreq('');
      setInterval(1);
      if (!contact) setPicked(null);
      setError(null);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the task.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-3" aria-label="New task">
      {error && <Banner tone="error">{error}</Banner>}
      <input
        aria-label="Task"
        placeholder="What needs doing?"
        className={inputClass}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        maxLength={300}
        required
      />
      <div className="flex flex-wrap gap-2">
        <input
          type="date"
          aria-label="Due date"
          className={`${inputClass} w-44!`}
          value={dueDate}
          onChange={(e) => setDueDate(e.target.value)}
          required
        />
        <input
          type="time"
          aria-label="Time (optional)"
          className={`${inputClass} w-32!`}
          value={dueTime}
          onChange={(e) => setDueTime(e.target.value)}
        />
        <select
          aria-label="Priority"
          className={`${inputClass} w-32!`}
          value={priority}
          onChange={(e) => setPriority(e.target.value as typeof priority)}
        >
          <option value="high">High</option>
          <option value="normal">Normal</option>
          <option value="low">Low</option>
        </select>
        <select
          aria-label="Repeats"
          className={`${inputClass} w-40!`}
          value={freq}
          onChange={(e) => setFreq(e.target.value as Freq)}
        >
          <option value="">Doesn't repeat</option>
          <option value="daily">Daily</option>
          <option value="weekdays">Weekdays</option>
          <option value="weekly">Weekly</option>
          <option value="monthly">Monthly</option>
        </select>
        {freq && (
          <label className="flex items-center gap-2 text-sm">
            every
            <input
              type="number"
              min={1}
              max={365}
              aria-label="Repeat interval"
              className={`${inputClass} w-20!`}
              value={interval}
              onChange={(e) => setInterval(Number(e.target.value) || 1)}
            />
          </label>
        )}
      </div>
      {!contact && <ContactPicker value={picked} onChange={setPicked} />}
      <Button type="submit" variant="primary" disabled={busy || !title.trim() || !dueDate}>
        Add task
      </Button>
    </form>
  );
}

export function ContactPicker({
  value,
  onChange,
}: {
  value: { id: string; name: string } | null;
  onChange: (v: { id: string; name: string } | null) => void;
}) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<ContactSummary[]>([]);

  useEffect(() => {
    if (q.trim().length < 2) return;
    let live = true;
    const t = setTimeout(() => {
      api
        .contacts({ q })
        .then((r) => live && setResults(r.slice(0, 8)))
        .catch(() => undefined);
    }, 150);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q]);

  if (value) {
    return (
      <p className="flex items-center gap-2 text-sm">
        Linked to <span className="font-medium">{value.name}</span>
        <Button variant="ghost" onClick={() => onChange(null)}>
          Remove link
        </Button>
      </p>
    );
  }
  const shown = q.trim().length >= 2 ? results : [];
  return (
    <div>
      <input
        aria-label="Link to a contact (optional)"
        placeholder="Link to a contact (optional): type a name"
        className={inputClass}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {shown.length > 0 && (
        <ul className="mt-1 rounded-lg ring-1 ring-gray-200 dark:ring-gray-800">
          {shown.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                className="block min-h-10 w-full px-3 text-left text-sm hover:bg-gray-50 dark:hover:bg-gray-800"
                onClick={() => {
                  onChange({ id: c.id, name: displayName(c) });
                  setQ('');
                  setResults([]);
                }}
              >
                {displayName(c)}
                {c.propertyAddress && <span className="text-gray-500"> · {c.propertyAddress}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
