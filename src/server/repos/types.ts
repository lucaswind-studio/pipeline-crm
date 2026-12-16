import type {
  Activity,
  Contact,
  Deal,
  InternalDncEntry,
  Settings,
  SkipLedgerEntry,
  Task,
} from '../../shared/types.ts';
import type { ContactInput } from '../../shared/contact.ts';

/**
 * Storage-agnostic repository contracts. Routes and services depend only on these,
 * so SQLite can be swapped (or a sync layer added) without touching the rest of the app.
 */
export interface ContactsRepo {
  create(input: ContactInput): Contact;
  get(id: string): Contact | null;
  listAll(): Contact[];
  count(opts?: { includeArchived?: boolean }): number;
  deleteDemo(): number;
  hasDemo(): boolean;
}

export interface ActivitiesRepo {
  add(a: Omit<Activity, 'id'> & { id?: string }): Activity;
  listAll(): Activity[];
}

export interface TasksRepo {
  add(t: Task): Task;
  listAll(): Task[];
}

export interface DealsRepo {
  add(d: Deal): Deal;
  listAll(): Deal[];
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
