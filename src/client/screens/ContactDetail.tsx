import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { Activity, ActivityKind, Contact, Email, Phone } from '../../shared/types.ts';
import { CONTACT_TYPES, STAGES_BY_TYPE } from '../../shared/types.ts';
import { ACTIVITY_LABEL, OUTCOME_LABEL, TYPE_LABEL } from '../../shared/labels.ts';
import { displayName, isAbsentee } from '../../shared/contact.ts';
import { formatPhone } from '../../shared/phone.ts';
import { MATRIX_HOME, SKIP_GENIE_HOME, pcpaoUrl, sunbizUrl } from '../../shared/links.ts';
import { api, type ContactDetail } from '../api.ts';
import { useApp } from '../AppContext.tsx';
import { Banner, Button, Card, Field, PageHeader, inputClass } from '../components/ui.tsx';
import { dateTime, money, shortDate } from '../format.ts';
import { SECTIONS, type FieldDef } from './contactFields.ts';
import { EligibilityBanner, PrepChecklist } from '../components/PrepChecklist.tsx';
import { TaskForm } from '../components/TaskForm.tsx';
import { Toast } from '../components/Toast.tsx';
import { DealForm, dealMath } from '../components/DealForm.tsx';
import { TaskList } from '../components/TaskList.tsx';
import { localDateOf } from '../../shared/time.ts';

type Draft = Record<string, unknown> & { phones: Phone[]; emails: Email[] };

export function ContactDetailScreen() {
  const { id = '' } = useParams();
  const { settings, bumpData } = useApp();
  const tz = settings?.timezone ?? 'America/New_York';
  const [detail, setDetail] = useState<ContactDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setDetail(await api.contact(id));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load contact.');
    }
  }, [id]);

  useEffect(() => {
    let live = true;
    api
      .contact(id)
      .then((d) => live && setDetail(d))
      .catch(
        (e: unknown) =>
          live && setError(e instanceof Error ? e.message : 'Could not load contact.'),
      );
    return () => {
      live = false;
    };
  }, [id]);

  if (error && !detail) {
    return (
      <>
        <PageHeader title="Contact" />
        <Banner tone="error">{error}</Banner>
      </>
    );
  }
  if (!detail) return <PageHeader title="Contact" />;
  const c = detail.contact;

  async function patch(p: Record<string, unknown>) {
    setSaving(true);
    try {
      await api.updateContact(c.id, p);
      await load();
      bumpData();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function saveDraft(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    // Send only editable fields; ids, timestamps and counters are owned by the server.
    const keys = [
      'firstName',
      'lastName',
      'type',
      'tags',
      ...SECTIONS.flatMap((s) => s.fields.map((f) => f.key)),
    ];
    const body: Record<string, unknown> = Object.fromEntries(keys.map((k) => [k, draft[k]]));
    body.phones = draft.phones
      .filter((p) => p.number.trim())
      .map((p) => ({
        id: p.id,
        number: p.number,
        label: p.label,
        source: p.source,
        dncChecked: p.dncChecked,
        dncCheckedAt: p.dncCheckedAt,
        textConsent: p.textConsent,
      }));
    body.emails = draft.emails.filter((x) => x.address.trim());
    if (await patch(body)) setDraft(null);
  }

  const absentee = isAbsentee(c);
  const editing = draft !== null;

  return (
    <>
      <nav className="mb-2 text-sm">
        <Link to="/contacts" className="text-gray-500 hover:underline dark:text-gray-400">
          ← Contacts
        </Link>
      </nav>
      <PageHeader title={displayName(c)}>
        {editing ? (
          <div className="flex gap-3">
            <Button onClick={() => setDraft(null)}>Cancel</Button>
            <Button variant="primary" type="submit" form="contact-form" disabled={saving}>
              {saving ? 'Saving…' : 'Save'}
            </Button>
          </div>
        ) : (
          <Button variant="primary" onClick={() => setDraft(toDraft(c))}>
            Edit
          </Button>
        )}
      </PageHeader>

      <div className="space-y-6">
        {error && <Banner tone="error">{error}</Banner>}
        {c.archived && (
          <Banner tone="warn">This contact is archived. It won't appear in lists or queues.</Banner>
        )}
        {c.offLimitsReason && (
          <Banner tone="error">Off-limits: {c.offLimitsReason}. Do not contact.</Banner>
        )}
        {detail.duplicates.length > 0 && (
          <Banner tone="warn">
            Possible duplicate:{' '}
            {detail.duplicates.map((d, i) => (
              <span key={d.contactId}>
                {i > 0 && ', '}
                <Link className="underline" to={`/contacts/${d.contactId}`}>
                  {d.name}
                </Link>{' '}
                (same {d.reason})
              </span>
            ))}
          </Banner>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <Chip>{TYPE_LABEL[c.type]}</Chip>
          <label className="flex items-center gap-2 text-sm">
            <span className="text-gray-500 dark:text-gray-400">Stage</span>
            <select
              className={`${inputClass} w-auto!`}
              value={c.stage}
              disabled={saving || editing}
              onChange={(e) => void patch({ stage: e.target.value })}
            >
              {STAGES_BY_TYPE[c.type].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          {absentee && <Chip tone="info">Absentee owner</Chip>}
          {c.isLLC && <Chip tone="info">LLC owner</Chip>}
          {c.isDemo && <Chip>Demo</Chip>}
          {c.tags.map((t) => (
            <Chip key={t}>#{t}</Chip>
          ))}
        </div>

        <DeepLinks c={c} />

        <EligibilityBanner
          e={detail.eligibility}
          onFix={(code) => {
            if (
              ['no_owner', 'no_llc_officers', 'off_limits', 'stage', 'do_not_contact'].includes(
                code,
              )
            ) {
              setDraft(toDraft(c));
            } else {
              document.getElementById('prep')?.scrollIntoView({ behavior: 'smooth' });
            }
          }}
        />

        {detail.prep && !editing && (
          <div id="prep">
            <PrepChecklist
              contact={c}
              steps={detail.prep}
              onChanged={load}
              onEdit={() => setDraft(toDraft(c))}
            />
          </div>
        )}

        {editing ? (
          <form id="contact-form" onSubmit={(e) => void saveDraft(e)} className="space-y-6">
            <Card title="Contact">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <Field label="First name">
                  <input
                    className={inputClass}
                    value={String(draft.firstName ?? '')}
                    onChange={(e) => setDraft({ ...draft, firstName: e.target.value })}
                  />
                </Field>
                <Field label="Last name">
                  <input
                    className={inputClass}
                    value={String(draft.lastName ?? '')}
                    onChange={(e) => setDraft({ ...draft, lastName: e.target.value })}
                  />
                </Field>
                <Field label="Type" hint="Changing type resets the stage.">
                  <select
                    className={inputClass}
                    value={String(draft.type)}
                    onChange={(e) => setDraft({ ...draft, type: e.target.value })}
                  >
                    {CONTACT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {TYPE_LABEL[t]}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Tags" hint="Comma-separated">
                  <input
                    className={inputClass}
                    value={(draft.tags as string[]).join(', ')}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        tags: e.target.value
                          .split(',')
                          .map((t) => t.trim())
                          .filter(Boolean),
                      })
                    }
                  />
                </Field>
              </div>
              <PhonesEditor
                phones={draft.phones}
                onChange={(phones) => setDraft({ ...draft, phones })}
              />
              <EmailsEditor
                emails={draft.emails}
                onChange={(emails) => setDraft({ ...draft, emails })}
              />
            </Card>
            {SECTIONS.filter((s) => s.types.includes(c.type)).map((s) => (
              <Card key={s.title} title={s.title}>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {s.fields.map((f) => (
                    <EditField
                      key={f.key}
                      f={f}
                      value={draft[f.key]}
                      onChange={(v) => setDraft({ ...draft, [f.key]: v })}
                    />
                  ))}
                </div>
              </Card>
            ))}
          </form>
        ) : (
          <>
            <Card title="Contact">
              <PhonesView contactId={c.id} phones={c.phones} tz={tz} onChanged={load} />
              <EmailsView emails={c.emails} />
            </Card>
            {SECTIONS.filter((s) => s.types.includes(c.type)).map((s) => (
              <Card key={s.title} title={s.title}>
                {s.title === 'Skip trace' && (
                  <p className="mb-3 text-sm text-gray-500 dark:text-gray-400">
                    Order: county owner first, LLC officers from Sunbiz, then skip trace by name
                    (not address).
                  </p>
                )}
                <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
                  {s.fields.map((f) => (
                    <div key={f.key} className={f.wide ? 'sm:col-span-2 lg:col-span-3' : ''}>
                      <dt className="text-xs text-gray-500 dark:text-gray-400">{f.label}</dt>
                      <dd className="text-sm whitespace-pre-wrap">{show(f, c[f.key], tz)}</dd>
                    </div>
                  ))}
                </dl>
              </Card>
            ))}
          </>
        )}

        <Timeline contactId={c.id} activities={detail.activities} tz={tz} onLogged={load} />

        <div className="grid gap-6 md:grid-cols-2">
          <Card title="Tasks">
            {detail.tasks.length > 0 && (
              <div className="mb-4">
                <TaskList
                  tasks={detail.tasks.map((t) => ({ ...t, contactName: null }))}
                  timeZone={tz}
                  showContact={false}
                  onComplete={(id) => void api.completeTask(id).then(load)}
                  onReopen={(id) => void api.reopenTask(id).then(load)}
                />
              </div>
            )}
            <TaskForm
              today={localDateOf(new Date(), tz)}
              contact={{ id: c.id, name: displayName(c) }}
              onSaved={() => void load()}
            />
          </Card>
          <Card
            title="Deals"
            action={
              <Link
                to="/deals"
                className="text-sm font-medium text-accent-700 underline dark:text-accent-500"
              >
                All deals
              </Link>
            }
          >
            {detail.deals.length > 0 && (
              <ul className="mb-4 space-y-2 text-sm">
                {detail.deals.map((d) => (
                  <li key={d.id}>
                    <span className="font-medium">
                      {d.side === 'buyer' ? 'Buyer side' : 'Listing side'} ·{' '}
                      {d.status === 'fell_through' ? 'fell through' : d.status}
                    </span>
                    <span className="block text-gray-600 tabular-nums dark:text-gray-400">
                      {dealMath(d)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {settings && (
              <DealForm
                settings={settings}
                today={localDateOf(new Date(), tz)}
                contact={{ id: c.id, name: displayName(c) }}
                onSaved={() => void load()}
              />
            )}
          </Card>
        </div>

        <div className="border-t border-gray-200 pt-6 dark:border-gray-800">
          <Button
            variant={c.archived ? 'secondary' : 'danger'}
            disabled={saving}
            onClick={() => void patch({ archived: !c.archived })}
          >
            {c.archived ? 'Restore from archive' : 'Archive contact'}
          </Button>
          <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
            Contacts are archived, never deleted, so their history stays intact.
          </p>
        </div>
      </div>
    </>
  );
}

function toDraft(c: Contact): Draft {
  const { phones, emails, ...rest } = c;
  return { ...rest, phones: [...phones], emails: [...emails] } as Draft;
}

function Chip({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'info' }) {
  const cls =
    tone === 'info'
      ? 'bg-accent-50 text-accent-700 dark:bg-gray-800 dark:text-accent-500'
      : 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300';
  return <span className={`rounded-full px-3 py-1 text-xs font-medium ${cls}`}>{children}</span>;
}

function DeepLinks({ c }: { c: Contact }) {
  const links = [
    { href: pcpaoUrl(c), label: c.propertyAddress ? 'PCPAO: this address' : 'PCPAO' },
    { href: sunbizUrl(c), label: c.isLLC && c.ownerOfRecord ? 'Sunbiz: this LLC' : 'Sunbiz' },
    { href: SKIP_GENIE_HOME, label: 'Skip Genie' },
    { href: MATRIX_HOME, label: 'Matrix' },
  ];
  return (
    <div className="flex flex-wrap gap-2">
      {links.map((l) => (
        <a
          key={l.label}
          href={l.href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-accent-700 ring-1 ring-gray-300 hover:bg-gray-50 dark:text-accent-500 dark:ring-gray-700 dark:hover:bg-gray-800"
        >
          {l.label} ↗
        </a>
      ))}
    </div>
  );
}

function show(f: FieldDef, v: unknown, tz: string): string {
  if (v === null || v === undefined || v === '') return '—';
  switch (f.kind) {
    case 'money':
      return money(Number(v));
    case 'date':
      return shortDate(String(v), tz);
    case 'instant':
      return dateTime(String(v), tz);
    case 'bool':
    case 'triBool':
      return v ? 'Yes' : 'No';
    default:
      return String(v);
  }
}

function toLocalInput(iso: unknown): string {
  if (typeof iso !== 'string' || !iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function EditField({
  f,
  value,
  onChange,
}: {
  f: FieldDef;
  value: unknown;
  onChange: (v: unknown) => void;
}) {
  const wide = f.wide ? 'sm:col-span-2 lg:col-span-3' : '';
  let input: ReactNode;
  switch (f.kind) {
    case 'textarea':
      input = (
        <textarea
          rows={3}
          className={`${inputClass} py-2`}
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value || null)}
        />
      );
      break;
    case 'number':
    case 'money':
      input = (
        <input
          type="number"
          inputMode="decimal"
          className={inputClass}
          value={value === null || value === undefined ? '' : String(value)}
          onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
        />
      );
      break;
    case 'date':
      input = (
        <input
          type="date"
          className={inputClass}
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value || null)}
        />
      );
      break;
    case 'instant':
      input = (
        <input
          type="datetime-local"
          className={inputClass}
          value={toLocalInput(value)}
          onChange={(e) => onChange(e.target.value ? new Date(e.target.value).toISOString() : null)}
        />
      );
      break;
    case 'bool':
      return (
        <label className={`flex min-h-11 items-center gap-3 self-end text-sm ${wide}`}>
          <input
            type="checkbox"
            className="size-5 accent-accent-600"
            checked={Boolean(value)}
            onChange={(e) => onChange(e.target.checked)}
          />
          {f.label}
        </label>
      );
    case 'triBool':
      input = (
        <select
          className={inputClass}
          value={value === null || value === undefined ? '' : value ? 'yes' : 'no'}
          onChange={(e) => onChange(e.target.value === '' ? null : e.target.value === 'yes')}
        >
          <option value="">Unknown</option>
          <option value="yes">Yes</option>
          <option value="no">No</option>
        </select>
      );
      break;
    case 'select':
      input = (
        <select
          className={inputClass}
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value || null)}
        >
          <option value="">—</option>
          {f.options?.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      );
      break;
    default:
      input = (
        <input
          className={inputClass}
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value || null)}
        />
      );
  }
  return (
    <div className={wide}>
      <Field label={f.label}>{input}</Field>
    </div>
  );
}

function PhonesView({
  contactId,
  phones,
  tz,
  onChanged,
}: {
  contactId: string;
  phones: Phone[];
  tz: string;
  onChanged: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function act(fn: () => Promise<unknown>) {
    setBusy(true);
    try {
      await fn();
      setError(null);
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }
  if (phones.length === 0)
    return <p className="text-sm text-gray-500 dark:text-gray-400">No phone numbers.</p>;
  return (
    <>
      {error && <Banner tone="error">{error}</Banner>}
      <ul className="divide-y divide-gray-100 dark:divide-gray-800">
        {phones.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
            {p.internalDnc ? (
              <span className="font-medium text-gray-400 tabular-nums line-through">
                {formatPhone(p.number)}
              </span>
            ) : (
              <a
                href={`tel:${p.number}`}
                className="font-medium text-accent-700 tabular-nums hover:underline dark:text-accent-500"
              >
                {formatPhone(p.number)}
              </a>
            )}
            {p.label && <span className="text-gray-500 dark:text-gray-400">{p.label}</span>}
            <span className="text-xs text-gray-400">{p.source.replace('_', ' ')}</span>
            {p.internalDnc ? (
              <span className="rounded bg-red-50 px-1.5 py-0.5 text-xs font-medium text-red-700 dark:bg-red-950 dark:text-red-300">
                Do not call (internal)
              </span>
            ) : p.dncChecked ? (
              <span className="rounded bg-gray-100 px-1.5 py-0.5 text-xs dark:bg-gray-800">
                DNC checked {p.dncCheckedAt ? shortDate(p.dncCheckedAt, tz) : ''}
              </span>
            ) : (
              <span className="rounded bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                DNC not checked
              </span>
            )}
            {p.textConsent && !p.internalDnc && (
              <span className="text-xs text-gray-500">texting OK</span>
            )}
            {!p.internalDnc && (
              <span className="ml-auto flex gap-1">
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void act(() => api.setDncChecked(contactId, p.id, !p.dncChecked))}
                >
                  {p.dncChecked ? 'Undo DNC tick' : 'Tick DNC checked'}
                </Button>
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    const reason = window.prompt(
                      `Block ${formatPhone(p.number)} from calls and texts permanently? Reason (optional):`,
                      'Asked not to be called',
                    );
                    if (reason !== null)
                      void act(() => api.addInternalDnc(p.number, reason || null, contactId));
                  }}
                >
                  Do not call
                </Button>
              </span>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

function EmailsView({ emails }: { emails: Email[] }) {
  if (emails.length === 0) return null;
  return (
    <ul className="mt-3 space-y-1">
      {emails.map((e) => (
        <li key={e.id} className="text-sm">
          <a
            href={`mailto:${e.address}`}
            className="text-accent-700 hover:underline dark:text-accent-500"
          >
            {e.address}
          </a>
          {e.label && <span className="ml-2 text-gray-500">{e.label}</span>}
        </li>
      ))}
    </ul>
  );
}

function PhonesEditor({ phones, onChange }: { phones: Phone[]; onChange: (p: Phone[]) => void }) {
  const update = (i: number, p: Partial<Phone>) =>
    onChange(phones.map((x, j) => (j === i ? { ...x, ...p } : x)));
  return (
    <fieldset className="mt-6">
      <legend className="mb-2 text-sm font-medium text-gray-700 dark:text-gray-300">Phones</legend>
      <div className="space-y-3">
        {phones.map((p, i) => (
          <div key={p.id} className="flex flex-wrap items-center gap-2">
            <input
              aria-label={`Phone ${i + 1}`}
              type="tel"
              className={`${inputClass} w-44!`}
              value={p.number}
              onChange={(e) => update(i, { number: e.target.value })}
            />
            <input
              aria-label={`Phone ${i + 1} label`}
              placeholder="Label"
              className={`${inputClass} w-28!`}
              value={p.label}
              onChange={(e) => update(i, { label: e.target.value })}
            />
            <select
              aria-label={`Phone ${i + 1} source`}
              className={`${inputClass} w-32!`}
              value={p.source}
              onChange={(e) => update(i, { source: e.target.value as Phone['source'] })}
            >
              <option value="skip_trace">Skip trace</option>
              <option value="county">County</option>
              <option value="manual">Manual</option>
            </select>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-5 accent-accent-600"
                checked={p.dncChecked}
                onChange={(e) =>
                  update(i, {
                    dncChecked: e.target.checked,
                    dncCheckedAt: e.target.checked ? new Date().toISOString() : null,
                  })
                }
              />
              DNC checked
            </label>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-5 accent-accent-600"
                checked={p.textConsent}
                onChange={(e) => update(i, { textConsent: e.target.checked })}
              />
              Text consent
            </label>
            <Button variant="ghost" onClick={() => onChange(phones.filter((_, j) => j !== i))}>
              Remove
            </Button>
          </div>
        ))}
        <Button
          onClick={() =>
            onChange([
              ...phones,
              {
                id: crypto.randomUUID(),
                number: '',
                label: '',
                source: 'manual',
                dncChecked: false,
                dncCheckedAt: null,
                internalDnc: false,
                textConsent: false,
              },
            ])
          }
        >
          Add phone
        </Button>
      </div>
    </fieldset>
  );
}

function EmailsEditor({ emails, onChange }: { emails: Email[]; onChange: (e: Email[]) => void }) {
  return (
    <fieldset className="mt-6">
      <legend className="mb-2 text-sm font-medium text-gray-700 dark:text-gray-300">Emails</legend>
      <div className="space-y-3">
        {emails.map((e, i) => (
          <div key={e.id} className="flex flex-wrap items-center gap-2">
            <input
              aria-label={`Email ${i + 1}`}
              type="email"
              className={`${inputClass} w-72!`}
              value={e.address}
              onChange={(ev) =>
                onChange(emails.map((x, j) => (j === i ? { ...x, address: ev.target.value } : x)))
              }
            />
            <Button variant="ghost" onClick={() => onChange(emails.filter((_, j) => j !== i))}>
              Remove
            </Button>
          </div>
        ))}
        <Button
          onClick={() => onChange([...emails, { id: crypto.randomUUID(), address: '', label: '' }])}
        >
          Add email
        </Button>
      </div>
    </fieldset>
  );
}

const LOGGABLE: ActivityKind[] = [
  'note',
  'text_sent',
  'email_sent',
  'letter_sent',
  'conversation',
  'appointment_set',
  'listing_appointment_held',
  'agreement_signed',
  'open_house',
];

/** Milestones that get the brief celebration. Closings celebrate from Deals. */
const CELEBRATE: Partial<Record<ActivityKind, string>> = {
  appointment_set: 'Appointment set. Nice work.',
  agreement_signed: 'Agreement signed. Nice work.',
};

function Timeline({
  contactId,
  activities,
  tz,
  onLogged,
}: {
  contactId: string;
  activities: Activity[];
  tz: string;
  onLogged: () => Promise<void>;
}) {
  const [kind, setKind] = useState<ActivityKind>('note');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const clearToast = useCallback(() => setToast(null), []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (kind === 'note' && !notes.trim()) return;
    setBusy(true);
    try {
      await api.logActivity({ contactId, kind, notes: notes.trim() || null });
      setNotes('');
      setError(null);
      setToast(CELEBRATE[kind] ?? null);
      await onLogged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not log.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Activity">
      <Toast text={toast} onDone={clearToast} />
      <form onSubmit={(e) => void submit(e)} className="mb-5 flex flex-wrap gap-2">
        <select
          aria-label="Activity type"
          className={`${inputClass} w-40!`}
          value={kind}
          onChange={(e) => setKind(e.target.value as ActivityKind)}
        >
          {LOGGABLE.map((k) => (
            <option key={k} value={k}>
              {ACTIVITY_LABEL[k]}
            </option>
          ))}
        </select>
        <input
          aria-label="Activity note"
          placeholder="Note"
          className={`${inputClass} min-w-48! flex-1`}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
        <Button type="submit" disabled={busy || (kind === 'note' && !notes.trim())}>
          Log
        </Button>
      </form>
      {error && <Banner tone="error">{error}</Banner>}
      {activities.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">No activity yet.</p>
      ) : (
        <ol className="space-y-3">
          {activities.map((a) => (
            <li key={a.id} className="flex gap-4 text-sm">
              <time
                className="w-32 shrink-0 text-gray-500 tabular-nums dark:text-gray-400"
                dateTime={a.timestamp}
              >
                {dateTime(a.timestamp, tz)}
              </time>
              <span>
                <span className="font-medium">{ACTIVITY_LABEL[a.kind]}</span>
                {a.outcome && a.outcome !== a.kind && (
                  <span className="text-gray-500"> · {OUTCOME_LABEL[a.outcome]}</span>
                )}
                {a.notes && (
                  <span className="block text-gray-700 dark:text-gray-300">{a.notes}</span>
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
