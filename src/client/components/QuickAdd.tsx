import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { ContactType, DuplicateMatch } from '../../shared/types.ts';
import { CONTACT_TYPES } from '../../shared/types.ts';
import { TYPE_LABEL } from '../../shared/labels.ts';
import { api } from '../api.ts';
import { Modal } from './Modal.tsx';
import { Banner, Button, Field, inputClass } from './ui.tsx';

export function QuickAdd({ onClose, onSaved }: { onClose: () => void; onSaved?: () => void }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [type, setType] = useState<ContactType>('sphere');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ id: string; duplicates: DuplicateMatch[] } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api.quickAdd({
        name,
        phone: phone || undefined,
        type,
        note: note || undefined,
      });
      setSaved({ id: r.contact.id, duplicates: r.duplicates });
      onSaved?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  }

  if (saved) {
    return (
      <Modal title="Contact added" onClose={onClose}>
        {saved.duplicates.length > 0 && (
          <div className="mb-4">
            <Banner tone="warn">
              Possible duplicate:{' '}
              {saved.duplicates.map((d, i) => (
                <span key={d.contactId}>
                  {i > 0 && ', '}
                  <Link className="underline" to={`/contacts/${d.contactId}`} onClick={onClose}>
                    {d.name}
                  </Link>{' '}
                  (same {d.reason})
                </span>
              ))}
            </Banner>
          </div>
        )}
        <div className="flex justify-end gap-3">
          <Button onClick={onClose}>Done</Button>
          <Link
            to={`/contacts/${saved.id}`}
            onClick={onClose}
            className="inline-flex min-h-11 items-center rounded-lg bg-accent-600 px-4 text-sm font-medium text-white hover:bg-accent-700"
          >
            Open contact
          </Link>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="Quick add" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)} className="space-y-4">
        {error && <Banner tone="error">{error}</Banner>}
        <Field label="Name">
          <input
            className={inputClass}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            autoComplete="off"
          />
        </Field>
        <Field label="Phone">
          <input
            className={inputClass}
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            autoComplete="off"
          />
        </Field>
        <fieldset>
          <legend className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">
            Type
          </legend>
          <div className="flex gap-2">
            {CONTACT_TYPES.map((t) => (
              <label
                key={t}
                className={`flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-lg text-sm font-medium ring-1 ${
                  type === t
                    ? 'bg-accent-50 text-accent-700 ring-accent-600 dark:bg-gray-800 dark:text-accent-500'
                    : 'ring-gray-300 dark:ring-gray-700'
                }`}
              >
                <input
                  type="radio"
                  name="qa-type"
                  className="sr-only"
                  checked={type === t}
                  onChange={() => setType(t)}
                />
                {TYPE_LABEL[t]}
              </label>
            ))}
          </div>
        </fieldset>
        <Field label="Note">
          <input
            className={inputClass}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            autoComplete="off"
          />
        </Field>
        <div className="flex justify-end gap-3 pt-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy || !name.trim()}>
            {busy ? 'Saving…' : 'Add contact'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
