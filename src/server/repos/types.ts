import type {
  Activity,
  Contact,
  ContactQuery,
  ContactSummary,
  Deal,
  DuplicateMatch,
  InternalDncEntry,
  Settings,
  SkipLedgerEntry,
  Task,
} from '../../shared/types.ts';
import type { ContactInput, ContactPatch } from '../../shared/contact.ts';

/**
 * Storage-agnostic repository contracts. Routes and services depend only on these,
 * so SQLite can be swapped (or a sync layer added) without touching the rest of the app.
 */
export interface ContactsRepo {
  create(input: ContactInput): Contact;
  get(id: string): Contact | null;
  /** Patch scalar fields; if phones/emails are given they replace the existing lists. */
  update(id: string, patch: ContactPatch): Contact | null;
  search(query: ContactQuery): ContactSummary[];
  findDuplicates(
    probe: { addressKey?: string | null; phones?: string[]; emails?: string[] },
    excludeId?: string,
  ): DuplicateMatch[];
  listAll(): Contact[];
  count(opts?: { includeArchived?: boolean }): number;
  deleteDemo(): number;
  hasDemo(): boolean;
  /** contactId -> type, for stats. */
  typeMap(): Map<string, Contact['type']>;
}

export interface ActivitiesRepo {
  add(a: Omit<Activity, 'id'> & { id?: string }): Activity;
  listAll(): Activity[];
  listForContact(contactId: string): Activity[];
  /** Most recent dial per contact. */
  lastDials(): Map<string, Pick<Activity, 'outcome' | 'timestamp'>>;
  /** Activities with from <= timestamp < to (ISO instants). */
  listBetween(from: string, to: string): Activity[];
  /** Timestamps of every dial, oldest first (for the streak). */
  dialTimestamps(): string[];
}

export interface TasksRepo {
  add(t: Task): Task;
  get(id: string): Task | null;
  update(id: string, patch: Partial<Omit<Task, 'id' | 'createdAt'>>): Task | null;
  remove(id: string): boolean;
  listAll(): Task[];
  listForContact(contactId: string): Task[];
}

export interface DealsRepo {
  add(d: Deal): Deal;
  get(id: string): Deal | null;
  update(id: string, patch: Partial<Omit<Deal, 'id' | 'createdAt'>>): Deal | null;
  listAll(): Deal[];
  listForContact(contactId: string): Deal[];
}

export interface SkipLedgerRepo {
  add(e: SkipLedgerEntry): SkipLedgerEntry;
  listAll(): SkipLedgerEntry[];
}

export interface InternalDncRepo {
  add(number: string, reason: string | null, addedAt?: string): InternalDncEntry;
  has(number: string): boolean;
  listAll(): InternalDncEntry[];
}

export interface SettingsRepo {
  get(): Settings;
  update(patch: Partial<Settings>): Settings;
}

export interface MetaRepo {
  get(key: MetaKey): string | null;
  set(key: MetaKey, value: string | null): void;
}

export type MetaKey = 'lastBackupAt' | 'lastCalendarExportAt' | 'lastCalendarExportHash';

export interface Repositories {
  contacts: ContactsRepo;
  activities: ActivitiesRepo;
  tasks: TasksRepo;
  deals: DealsRepo;
  skipLedger: SkipLedgerRepo;
  internalDnc: InternalDncRepo;
  settings: SettingsRepo;
  meta: MetaRepo;
  /** Run fn atomically. */
  transaction<T>(fn: () => T): T;
  /** Remove every row from every table (used by backup import). */
  wipeAll(): void;
}
