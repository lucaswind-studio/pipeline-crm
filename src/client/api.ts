import type {
  Activity,
  AppStatus,
  Contact,
  ContactSummary,
  Deal,
  DuplicateMatch,
  Settings,
  Task,
} from '../shared/types.ts';

export interface ContactDetail {
  contact: Contact;
  activities: Activity[];
  tasks: Task[];
  deals: Deal[];
  duplicates: DuplicateMatch[];
  prep: PrepStep[] | null;
  eligibility: Eligibility;
}

export interface ContactFilters {
  q?: string;
  type?: string;
  stage?: string;
  archived?: boolean;
}

import type { ImportPreview, ImportRequest } from '../server/services/importer.ts';
import type { VerifyResult, VerifyRow } from '../server/services/compliance.ts';
import type { Eligibility, PrepStep } from '../shared/compliance.ts';
import type { InternalDncEntry, MlsStatus, Outcome, SkipLedgerEntry } from '../shared/types.ts';
import type { QueueItem, QueueMode } from '../shared/queue.ts';
import type { SkipStatus } from '../shared/skip.ts';
import type { TaskRow } from '../server/services/tasks.ts';
import type { CalendarStatus } from '../server/services/calendar.ts';
import type { CalendarItem, CalendarRange } from '../shared/ics.ts';
import type { DealRow } from '../server/services/deals.ts';
import type { IncomeSummary } from '../shared/income.ts';

export type { DealRow, IncomeSummary };
import type { Dashboard } from '../server/services/dashboard.ts';
export type { Dashboard };

export interface DealInput {
  contactId?: string | null;
  side?: 'listing' | 'buyer';
  salePrice?: number;
  commissionPct?: number;
  splitPct?: number;
  status?: 'pending' | 'closed' | 'fell_through';
  closedDate?: string | null;
}

export type { TaskRow, CalendarStatus, CalendarItem };

export interface TaskInput {
  title?: string;
  dueDate?: string;
  dueTime?: string | null;
  priority?: 'low' | 'normal' | 'high';
  contactId?: string | null;
  recurrence?: { freq: 'daily' | 'weekdays' | 'weekly' | 'monthly'; interval: number } | null;
}

export interface SkipSummary extends SkipStatus {
  pacing: { label: string; credits: number }[];
  entries: SkipLedgerEntry[];
}

export interface OutcomeBody {
  outcome: Outcome;
  phoneId?: string | null;
  note?: string | null;
  callbackAt?: string | null;
  appointmentAt?: string | null;
}

export type { VerifyRow };

export type { ImportPreview, ImportRequest };

export interface ImportResult {
  batchId: string;
  imported: number;
  merged: number;
  skippedDuplicates: number;
  errors: number;
}

export class ApiError extends Error {}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data: unknown = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (data as { error?: string }).error ?? `Request failed (${res.status})`;
    throw new ApiError(msg);
  }
  return data as T;
}

export const api = {
  status: () => request<AppStatus>('GET', '/api/status'),
  settings: () => request<Settings>('GET', '/api/settings'),
  saveSettings: (s: Partial<Settings>) => request<Settings>('PUT', '/api/settings', s),
  backupNow: () => request<{ file: string; backups: string[] }>('POST', '/api/backup/run'),
  backups: () => request<{ backups: string[] }>('GET', '/api/backup/list'),
  importBackup: (json: unknown) =>
    request<{ contacts: number; activities: number; tasks: number; deals: number }>(
      'POST',
      '/api/import',
      json,
    ),
  loadDemo: () => request<{ contacts: number }>('POST', '/api/demo/load'),
  clearDemo: () => request<{ removed: number }>('DELETE', '/api/demo'),

  contacts: (f: ContactFilters) => {
    const p = new URLSearchParams();
    if (f.q) p.set('q', f.q);
    if (f.type) p.set('type', f.type);
    if (f.stage) p.set('stage', f.stage);
    if (f.archived) p.set('archived', '1');
    return request<ContactSummary[]>('GET', `/api/contacts?${p.toString()}`);
  },
  contact: (id: string) => request<ContactDetail>('GET', `/api/contacts/${encodeURIComponent(id)}`),
  createContact: (body: unknown) =>
    request<{ contact: Contact; duplicates: DuplicateMatch[] }>('POST', '/api/contacts', body),
  updateContact: (id: string, patch: unknown) =>
    request<Contact>('PATCH', `/api/contacts/${encodeURIComponent(id)}`, patch),
  quickAdd: (body: { name: string; phone?: string; type: string; note?: string }) =>
    request<{ contact: Contact; duplicates: DuplicateMatch[] }>(
      'POST',
      '/api/contacts/quick',
      body,
    ),
  intakePreview: (req: ImportRequest) => request<ImportPreview>('POST', '/api/intake/preview', req),
  intakeCommit: (req: ImportRequest) => request<ImportResult>('POST', '/api/intake/commit', req),
  verifyMls: (id: string, status: MlsStatus) =>
    request<VerifyResult>('POST', `/api/contacts/${encodeURIComponent(id)}/mls`, { status }),
  verifyBulk: (ids: string[], status: MlsStatus) =>
    request<{ updated: number; suggestFollowUpOn: string | null }>('POST', '/api/mls/bulk', {
      ids,
      status,
    }),
  verifyToday: () => request<VerifyRow[]>('GET', '/api/verify-today'),
  markSkipTraced: (id: string, match?: string) =>
    request<Contact>('POST', `/api/contacts/${encodeURIComponent(id)}/skip-traced`, {
      searchType: 'name',
      match,
    }),
  setDncChecked: (id: string, phoneId: string, checked: boolean) =>
    request<Contact>(
      'POST',
      `/api/contacts/${encodeURIComponent(id)}/phones/${encodeURIComponent(phoneId)}/dnc-checked`,
      {
        checked,
      },
    ),
  internalDnc: () => request<InternalDncEntry[]>('GET', '/api/dnc'),
  addInternalDnc: (number: string, reason: string | null, contactId?: string) =>
    request<InternalDncEntry>('POST', '/api/dnc', { number, reason, contactId }),
  logActivity: (body: {
    contactId: string | null;
    kind: string;
    notes?: string | null;
    outcome?: string | null;
  }) => request<Activity>('POST', '/api/activities', body),
  queue: (mode: QueueMode) => request<{ items: QueueItem[] }>('GET', `/api/queue?mode=${mode}`),
  logOutcome: (id: string, body: OutcomeBody) =>
    request<{ contact: Contact; celebrate: boolean; blocked: string[] }>(
      'POST',
      `/api/contacts/${encodeURIComponent(id)}/outcome`,
      body,
    ),
  skip: () => request<SkipSummary>('GET', '/api/skip'),
  tasks: () => request<TaskRow[]>('GET', '/api/tasks'),
  createTask: (body: TaskInput) => request<Task>('POST', '/api/tasks', body),
  updateTask: (id: string, body: TaskInput) =>
    request<Task>('PATCH', `/api/tasks/${encodeURIComponent(id)}`, body),
  completeTask: (id: string) =>
    request<{ done: Task; next: Task | null }>(
      'POST',
      `/api/tasks/${encodeURIComponent(id)}/complete`,
    ),
  reopenTask: (id: string) => request<Task>('POST', `/api/tasks/${encodeURIComponent(id)}/reopen`),
  deleteTask: (id: string) => request<null>('DELETE', `/api/tasks/${encodeURIComponent(id)}`),
  dashboard: () => request<Dashboard>('GET', '/api/dashboard'),
  deals: () => request<{ deals: DealRow[]; summary: IncomeSummary }>('GET', '/api/deals'),
  createDeal: (body: DealInput) =>
    request<{ deal: DealRow; celebrate: boolean }>('POST', '/api/deals', body),
  updateDeal: (id: string, body: DealInput) =>
    request<{ deal: DealRow; celebrate: boolean }>(
      'PATCH',
      `/api/deals/${encodeURIComponent(id)}`,
      body,
    ),
  calendarStatus: () => request<CalendarStatus>('GET', '/api/calendar/status'),
  calendarPreview: (days: number) =>
    request<{ items: CalendarItem[]; range: CalendarRange }>(
      'GET',
      `/api/calendar/preview?days=${days}`,
    ),
  calendarFileUrl: (days: number) => `/api/calendar.ics?days=${days}`,
  logSkip: (body: { date?: string; searchType: 'name' | 'address'; note?: string | null }) =>
    request<SkipLedgerEntry>('POST', '/api/skip', body),
};
