import { z } from 'zod';
import type { Repositories } from '../repos/types.ts';
import type {
  Activity,
  Contact,
  Deal,
  InternalDncEntry,
  Settings,
  SkipLedgerEntry,
  Task,
} from '../../shared/types.ts';
import { SCHEMA_VERSION } from '../db/schema.ts';

export const BACKUP_FORMAT = 'pipeline-backup';

export interface JsonBackup {
  format: typeof BACKUP_FORMAT;
  schemaVersion: number;
  exportedAt: string;
  data: {
    settings: Settings;
    contacts: Contact[];
    activities: Activity[];
    tasks: Task[];
    deals: Deal[];
    skipLedger: SkipLedgerEntry[];
    internalDnc: InternalDncEntry[];
  };
}

export function exportAll(repos: Repositories, now: Date): JsonBackup {
  return {
    format: BACKUP_FORMAT,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    data: {
      settings: repos.settings.get(),
      contacts: repos.contacts.listAll(),
      activities: repos.activities.listAll(),
      tasks: repos.tasks.listAll(),
      deals: repos.deals.listAll(),
      skipLedger: repos.skipLedger.listAll(),
      internalDnc: repos.internalDnc.listAll(),
    },
  };
}

// Light structural check; row-level types are trusted because the file came from this app.
const backupShape = z.object({
  format: z.literal(BACKUP_FORMAT),
  schemaVersion: z.number().int(),
  exportedAt: z.string(),
  data: z.object({
    settings: z.record(z.string(), z.unknown()),
    contacts: z.array(z.object({ id: z.string(), type: z.string() }).passthrough()),
    activities: z.array(z.object({ id: z.string() }).passthrough()),
    tasks: z.array(z.object({ id: z.string() }).passthrough()),
    deals: z.array(z.object({ id: z.string() }).passthrough()),
    skipLedger: z.array(z.object({ id: z.string() }).passthrough()),
    internalDnc: z.array(z.object({ number: z.string() }).passthrough()),
  }),
});

export interface ImportSummary {
  contacts: number;
  activities: number;
  tasks: number;
  deals: number;
}

/** Replace ALL data with the backup's contents, atomically. Throws on a malformed file. */
export function importAll(repos: Repositories, raw: unknown): ImportSummary {
  const parsed = backupShape.safeParse(raw);
  if (!parsed.success) throw new Error('This file is not a Pipeline backup.');
  if (parsed.data.schemaVersion > SCHEMA_VERSION) {
    throw new Error('This backup was made by a newer version of Pipeline. Update the app first.');
  }
  const d = (raw as JsonBackup).data;
  repos.transaction(() => {
    repos.wipeAll();
    repos.settings.update(d.settings);
    for (const e of d.internalDnc) repos.internalDnc.add(e.number, e.reason ?? null, e.addedAt);
    for (const c of d.contacts) repos.contacts.create(c);
    for (const a of d.activities) repos.activities.add(a);
    for (const t of d.tasks) repos.tasks.add(t);
    for (const x of d.deals) repos.deals.add(x);
    for (const s of d.skipLedger) repos.skipLedger.add(s);
  });
  return {
    contacts: d.contacts.length,
    activities: d.activities.length,
    tasks: d.tasks.length,
    deals: d.deals.length,
  };
}
