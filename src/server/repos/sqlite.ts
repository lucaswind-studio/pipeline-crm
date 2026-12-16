import type { Db } from '../db/connection.ts';
import type {
  Activity,
  Contact,
  ContactSummary,
  Deal,
  DuplicateMatch,
  Email,
  InternalDncEntry,
  Phone,
  Settings,
  SkipLedgerEntry,
  Task,
} from '../../shared/types.ts';
import {
  displayName,
  makeContact,
  makeEmail,
  makePhone,
  type ContactInput,
} from '../../shared/contact.ts';
import { addressKey } from '../../shared/address.ts';
import { DEFAULT_SETTINGS } from '../../shared/settings.ts';
import { settingsSchema } from '../../shared/validation.ts';
import { newId } from '../../shared/id.ts';
import type { MetaKey, Repositories } from './types.ts';

type Row = Record<string, unknown>;

const CONTACT_BOOL = ['archived', 'isDemo', 'isLLC', 'agreementSigned'] as const;
const CONTACT_NULLABLE_BOOL = ['homestead'] as const;
const CONTACT_JSON = ['tags', 'mailingAddress'] as const;

/** Columns stored on the contacts table (everything except phones/emails). */
const CONTACT_COLUMNS: (keyof Contact | 'addressKey')[] = [
  'id',
  'type',
  'tags',
  'archived',
  'isDemo',
  'firstName',
  'lastName',
  'mailingAddress',
  'propertyAddress',
  'addressKey',
  'city',
  'zip',
  'mlsNumber',
  'mlsStatus',
  'mlsStatusCheckedAt',
  'statusDate',
  'lastListPrice',
  'dom',
  'priceDropCount',
  'listingAgent',
  'listingOffice',
  'ownerOfRecord',
  'ownerMailingAddress',
  'isLLC',
  'llcOfficers',
  'lastSalePrice',
  'lastSaleDate',
  'homestead',
  'floodOrEvacZone',
  'permitsNote',
  'skipOwnerName',
  'skipMatch',
  'skipTracedAt',
  'skipType',
  'plannedCallBy',
  'trueValueLow',
  'trueValueHigh',
  'verdict',
  'whyItFailed',
  'valueAddAngle',
  'opener',
  'notes',
  'offLimitsReason',
  'letterSentAt',
  'emailSentAt',
  'agreementSigned',
  'agreementSignedAt',
  'budgetMin',
  'budgetMax',
  'areas',
  'timeline',
  'relationship',
  'personalRelationship',
  'desiredTouchCadenceDays',
  'stage',
  'source',
  'batchId',
  'lastContactedAt',
  'nextFollowUpAt',
  'attemptCount',
  'createdAt',
  'updatedAt',
];

function contactToRow(c: Contact): Row {
  const row: Row = { ...c, addressKey: addressKey(c.propertyAddress, c.zip) };
  delete row.phones;
  delete row.emails;
  for (const k of CONTACT_BOOL) row[k] = c[k] ? 1 : 0;
  for (const k of CONTACT_NULLABLE_BOOL) row[k] = c[k] === null ? null : c[k] ? 1 : 0;
  for (const k of CONTACT_JSON) row[k] = c[k] === null ? null : JSON.stringify(c[k]);
  return row;
}

function rowToContact(row: Row, phones: Phone[], emails: Email[]): Contact {
  const c: Row = { ...row };
  delete c.addressKey;
  for (const k of CONTACT_BOOL) c[k] = row[k] === 1;
  for (const k of CONTACT_NULLABLE_BOOL) c[k] = row[k] === null ? null : row[k] === 1;
  c.tags = JSON.parse(String(row.tags ?? '[]')) as string[];
  c.mailingAddress = row.mailingAddress ? JSON.parse(String(row.mailingAddress)) : null;
  c.phones = phones;
  c.emails = emails;
  return c as unknown as Contact;
}

function rowToPhone(row: Row, dnc: (n: string) => boolean): Phone {
  return {
    id: String(row.id),
    number: String(row.number),
    label: String(row.label),
    source: row.source as Phone['source'],
    dncChecked: row.dncChecked === 1,
    dncCheckedAt: (row.dncCheckedAt as string | null) ?? null,
    internalDnc: dnc(String(row.number)),
    textConsent: row.textConsent === 1,
  };
}

function rowToTask(r: Row): Task {
  return { ...r, recurrence: r.recurrence ? JSON.parse(String(r.recurrence)) : null } as Task;
}

function groupBy<T>(rows: Row[], map: (r: Row) => T): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const r of rows) {
    const key = String(r.contactId);
    const list = out.get(key);
    if (list) list.push(map(r));
    else out.set(key, [map(r)]);
  }
  return out;
}

export function createSqliteRepositories(
  db: Db,
  clock: () => Date = () => new Date(),
): Repositories {
  const placeholders = CONTACT_COLUMNS.map((c) => `@${c}`).join(', ');
  const insertContact = db.prepare(
    `INSERT INTO contacts (${CONTACT_COLUMNS.join(', ')}) VALUES (${placeholders})`,
  );
  const insertPhone = db.prepare(
    `INSERT INTO phones (id, contactId, position, number, label, source, dncChecked, dncCheckedAt, textConsent)
     VALUES (@id, @contactId, @position, @number, @label, @source, @dncChecked, @dncCheckedAt, @textConsent)`,
  );
  const insertEmail = db.prepare(
    `INSERT INTO emails (id, contactId, position, address, label) VALUES (@id, @contactId, @position, @address, @label)`,
  );
  const dncHas = db.prepare('SELECT 1 FROM internal_dnc WHERE number = ?').pluck();
  const isDnc = (n: string) => dncHas.get(n) !== undefined;

  function writePhonesEmails(c: Contact): void {
    c.phones.forEach((p, i) =>
      insertPhone.run({
        ...p,
        contactId: c.id,
        position: i,
        dncChecked: p.dncChecked ? 1 : 0,
        textConsent: p.textConsent ? 1 : 0,
      }),
    );
    c.emails.forEach((e, i) => insertEmail.run({ ...e, contactId: c.id, position: i }));
  }

  function loadContacts(rows: Row[], whole = false): Contact[] {
    if (rows.length === 0) return [];
    const phoneRows: Row[] = [];
    const emailRows: Row[] = [];
    if (whole) {
      // Whole table: two scans beat thousands of IN() lookups.
      phoneRows.push(...(db.prepare('SELECT * FROM phones ORDER BY position').all() as Row[]));
      emailRows.push(...(db.prepare('SELECT * FROM emails ORDER BY position').all() as Row[]));
    } else {
      const ids = rows.map((r) => String(r.id));
      // Chunk to stay under SQLite's bound-parameter limit.
      for (let i = 0; i < ids.length; i += 500) {
        const chunk = ids.slice(i, i + 500);
        const q = chunk.map(() => '?').join(',');
        phoneRows.push(
          ...(db
            .prepare(`SELECT * FROM phones WHERE contactId IN (${q}) ORDER BY position`)
            .all(...chunk) as Row[]),
        );
        emailRows.push(
          ...(db
            .prepare(`SELECT * FROM emails WHERE contactId IN (${q}) ORDER BY position`)
            .all(...chunk) as Row[]),
        );
      }
    }
    // One read of the do-not-call list instead of one query per phone.
    const dnc =
      phoneRows.length > 20
        ? new Set(db.prepare('SELECT number FROM internal_dnc').pluck().all() as string[])
        : null;
    const dncCheck = dnc ? (n: string) => dnc.has(n) : isDnc;
    const phones = groupBy(phoneRows, (r) => rowToPhone(r, dncCheck));
    const emails = groupBy(emailRows, (r) => ({
      id: String(r.id),
      address: String(r.address),
      label: String(r.label),
    }));
    return rows.map((r) =>
      rowToContact(r, phones.get(String(r.id)) ?? [], emails.get(String(r.id)) ?? []),
    );
  }

  const repos: Repositories = {
    contacts: {
      create(input: ContactInput) {
        const c = makeContact(input, clock());
        db.transaction(() => {
          insertContact.run(contactToRow(c));
          writePhonesEmails(c);
        })();
        return repos.contacts.get(c.id) as Contact;
      },
      get(id) {
        const row = db.prepare('SELECT * FROM contacts WHERE id = ?').get(id) as Row | undefined;
        return row ? (loadContacts([row])[0] ?? null) : null;
      },
      update(id, patch) {
        const current = repos.contacts.get(id);
        if (!current) return null;
        const next: Contact = {
          ...current,
          ...patch,
          id,
          createdAt: current.createdAt,
          updatedAt: clock().toISOString(),
          phones: patch.phones ? patch.phones.map(makePhone) : current.phones,
          emails: patch.emails ? patch.emails.map(makeEmail) : current.emails,
        };
        const sets = CONTACT_COLUMNS.filter((c) => c !== 'id')
          .map((c) => `${c} = @${c}`)
          .join(', ');
        db.transaction(() => {
          db.prepare(`UPDATE contacts SET ${sets} WHERE id = @id`).run(contactToRow(next));
          if (patch.phones) db.prepare('DELETE FROM phones WHERE contactId = ?').run(id);
          if (patch.emails) db.prepare('DELETE FROM emails WHERE contactId = ?').run(id);
          writePhonesEmails({
            ...next,
            phones: patch.phones ? next.phones : [],
            emails: patch.emails ? next.emails : [],
          });
        })();
        return repos.contacts.get(id);
      },
      search(query) {
        const where: string[] = ['c.archived = @archived'];
        const params: Record<string, unknown> = { archived: query.archived ? 1 : 0 };
        if (query.type) {
          where.push('c.type = @type');
          params.type = query.type;
        }
        if (query.stage) {
          where.push('c.stage = @stage');
          params.stage = query.stage;
        }
        if (query.tag) {
          where.push('EXISTS (SELECT 1 FROM json_each(c.tags) WHERE value = @tag)');
          params.tag = query.tag;
        }
        const q = query.q?.trim();
        if (q) {
          params.like = `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
          const digits = q.replace(/\D/g, '');
          const parts = [
            "(c.firstName || ' ' || c.lastName) LIKE @like ESCAPE '\\'",
            "c.propertyAddress LIKE @like ESCAPE '\\'",
            "c.ownerOfRecord LIKE @like ESCAPE '\\'",
            "c.skipOwnerName LIKE @like ESCAPE '\\'",
            "c.mlsNumber LIKE @like ESCAPE '\\'",
            "c.city LIKE @like ESCAPE '\\'",
            "c.batchId LIKE @like ESCAPE '\\'",
            "EXISTS (SELECT 1 FROM emails e WHERE e.contactId = c.id AND e.address LIKE @like ESCAPE '\\')",
          ];
          if (digits.length >= 3) {
            params.digits = `%${digits}%`;
            parts.push(
              'EXISTS (SELECT 1 FROM phones p WHERE p.contactId = c.id AND p.number LIKE @digits)',
            );
          }
          where.push(`(${parts.join(' OR ')})`);
        }
        const rows = db
          .prepare(
            `SELECT c.id, c.type, c.stage, c.firstName, c.lastName, c.ownerOfRecord, c.propertyAddress, c.city,
                    c.lastContactedAt, c.nextFollowUpAt, c.archived, c.offLimitsReason, c.isDemo, c.tags,
                    (SELECT p.number FROM phones p WHERE p.contactId = c.id ORDER BY p.position LIMIT 1) AS primaryPhone
             FROM contacts c WHERE ${where.join(' AND ')}
             ORDER BY c.updatedAt DESC`,
          )
          .all(params) as Row[];
        return rows.map((r): ContactSummary => ({
          id: String(r.id),
          type: r.type as ContactSummary['type'],
          stage: r.stage as ContactSummary['stage'],
          firstName: String(r.firstName),
          lastName: String(r.lastName),
          ownerOfRecord: (r.ownerOfRecord as string | null) ?? null,
          propertyAddress: (r.propertyAddress as string | null) ?? null,
          city: (r.city as string | null) ?? null,
          primaryPhone: (r.primaryPhone as string | null) ?? null,
          lastContactedAt: (r.lastContactedAt as string | null) ?? null,
          nextFollowUpAt: (r.nextFollowUpAt as string | null) ?? null,
          archived: r.archived === 1,
          offLimits: Boolean(r.offLimitsReason),
          isDemo: r.isDemo === 1,
          tags: JSON.parse(String(r.tags ?? '[]')) as string[],
        }));
      },
      findDuplicates(probe, excludeId) {
        const out = new Map<string, DuplicateMatch>();
        const nameOf = (id: string) => {
          const r = db
            .prepare(
              'SELECT firstName, lastName, ownerOfRecord, propertyAddress FROM contacts WHERE id = ?',
            )
            .get(id) as Pick<
            Contact,
            'firstName' | 'lastName' | 'ownerOfRecord' | 'propertyAddress'
          >;
          return displayName(r);
        };
        const add = (ids: string[], reason: DuplicateMatch['reason']) => {
          for (const id of ids) {
            if (id === excludeId || out.has(id)) continue;
            out.set(id, { contactId: id, name: nameOf(id), reason });
          }
        };
        if (probe.addressKey) {
          // Same street + same ZIP, or same street where either side has no ZIP.
          const [street = '', zip] = probe.addressKey.split('|');
          const ids = zip
            ? db
                .prepare('SELECT id FROM contacts WHERE addressKey = ? OR addressKey = ?')
                .pluck()
                .all(probe.addressKey, street)
            : db
                // Range scan on the index: every key that starts with "street|".
                .prepare(
                  'SELECT id FROM contacts WHERE addressKey = ? OR (addressKey > ? AND addressKey < ?)',
                )
                .pluck()
                .all(street, `${street}|`, `${street}}`);
          add(ids as string[], 'address');
        }
        for (const n of probe.phones ?? []) {
          add(
            db
              .prepare('SELECT DISTINCT contactId FROM phones WHERE number = ?')
              .pluck()
              .all(n) as string[],
            'phone',
          );
        }
        for (const e of probe.emails ?? []) {
          add(
            db
              .prepare('SELECT DISTINCT contactId FROM emails WHERE address = ? COLLATE NOCASE')
              .pluck()
              .all(e) as string[],
            'email',
          );
        }
        return [...out.values()];
      },
      listAll() {
        return loadContacts(
          db.prepare('SELECT * FROM contacts ORDER BY createdAt').all() as Row[],
          true,
        );
      },
      count(opts) {
        const sql = opts?.includeArchived
          ? 'SELECT COUNT(*) FROM contacts'
          : 'SELECT COUNT(*) FROM contacts WHERE archived = 0';
        return db.prepare(sql).pluck().get() as number;
      },
      deleteDemo() {
        return db.transaction(() => {
          const ids = db
            .prepare('SELECT id FROM contacts WHERE isDemo = 1')
            .pluck()
            .all() as string[];
          if (ids.length === 0) return 0;
          // Demo activity, tasks, deals and skips belong only to demo contacts; remove them too.
          for (const t of ['activities', 'tasks', 'deals', 'skip_ledger']) {
            db.prepare(
              `DELETE FROM ${t} WHERE contactId IN (SELECT id FROM contacts WHERE isDemo = 1)`,
            ).run();
          }
          return db.prepare('DELETE FROM contacts WHERE isDemo = 1').run().changes;
        })();
      },
      typeMap() {
        const rows = db.prepare('SELECT id, type FROM contacts').all() as {
          id: string;
          type: Contact['type'];
        }[];
        return new Map(rows.map((r) => [r.id, r.type]));
      },
      hasDemo() {
        return db.prepare('SELECT 1 FROM contacts WHERE isDemo = 1 LIMIT 1').get() !== undefined;
      },
    },

    activities: {
      add(a) {
        const act: Activity = { ...a, id: a.id ?? newId() };
        db.prepare(
          'INSERT INTO activities (id, contactId, timestamp, kind, outcome, notes) VALUES (@id, @contactId, @timestamp, @kind, @outcome, @notes)',
        ).run(act);
        return act;
      },
      listAll() {
        return db.prepare('SELECT * FROM activities ORDER BY timestamp').all() as Activity[];
      },
      listForContact(contactId) {
        return db
          .prepare('SELECT * FROM activities WHERE contactId = ? ORDER BY timestamp DESC')
          .all(contactId) as Activity[];
      },
      listBetween(from, to) {
        return db
          .prepare(
            'SELECT * FROM activities WHERE timestamp >= ? AND timestamp < ? ORDER BY timestamp',
          )
          .all(from, to) as Activity[];
      },
      dialTimestamps() {
        return db
          .prepare("SELECT timestamp FROM activities WHERE kind = 'dial' ORDER BY timestamp")
          .pluck()
          .all() as string[];
      },
      lastDials() {
        // SQLite returns the row holding MAX() for bare columns in an aggregate query.
        const rows = db
          .prepare(
            "SELECT contactId, outcome, MAX(timestamp) AS timestamp FROM activities WHERE kind = 'dial' AND contactId IS NOT NULL GROUP BY contactId",
          )
          .all() as { contactId: string; outcome: Activity['outcome']; timestamp: string }[];
        return new Map(
          rows.map((r) => [r.contactId, { outcome: r.outcome, timestamp: r.timestamp }]),
        );
      },
    },

    tasks: {
      add(t) {
        db.prepare(
          `INSERT INTO tasks (id, title, dueDate, dueTime, priority, status, contactId, recurrence, completedAt, createdAt)
           VALUES (@id, @title, @dueDate, @dueTime, @priority, @status, @contactId, @recurrence, @completedAt, @createdAt)`,
        ).run({ ...t, recurrence: t.recurrence ? JSON.stringify(t.recurrence) : null });
        return t;
      },
      listAll() {
        return (db.prepare('SELECT * FROM tasks ORDER BY dueDate').all() as Row[]).map(rowToTask);
      },
      get(id) {
        const r = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as Row | undefined;
        return r ? rowToTask(r) : null;
      },
      update(id, patch) {
        const cur = repos.tasks.get(id);
        if (!cur) return null;
        const next: Task = { ...cur, ...patch };
        db.prepare(
          `UPDATE tasks SET title = @title, dueDate = @dueDate, dueTime = @dueTime, priority = @priority,
             status = @status, contactId = @contactId, recurrence = @recurrence, completedAt = @completedAt
           WHERE id = @id`,
        ).run({ ...next, recurrence: next.recurrence ? JSON.stringify(next.recurrence) : null });
        return next;
      },
      remove(id) {
        return db.prepare('DELETE FROM tasks WHERE id = ?').run(id).changes > 0;
      },
      listForContact(contactId) {
        return (
          db
            .prepare('SELECT * FROM tasks WHERE contactId = ? ORDER BY dueDate')
            .all(contactId) as Row[]
        ).map(rowToTask);
      },
    },

    deals: {
      add(d) {
        db.prepare(
          `INSERT INTO deals (id, contactId, side, salePrice, commissionPct, splitPct, status, closedDate, createdAt)
           VALUES (@id, @contactId, @side, @salePrice, @commissionPct, @splitPct, @status, @closedDate, @createdAt)`,
        ).run(d);
        return d;
      },
      listAll() {
        return db.prepare('SELECT * FROM deals ORDER BY createdAt').all() as Deal[];
      },
      get(id) {
        return (db.prepare('SELECT * FROM deals WHERE id = ?').get(id) as Deal | undefined) ?? null;
      },
      update(id, patch) {
        const cur = repos.deals.get(id);
        if (!cur) return null;
        const next: Deal = { ...cur, ...patch };
        db.prepare(
          `UPDATE deals SET contactId = @contactId, side = @side, salePrice = @salePrice,
             commissionPct = @commissionPct, splitPct = @splitPct, status = @status, closedDate = @closedDate
           WHERE id = @id`,
        ).run(next);
        return next;
      },
      listForContact(contactId) {
        return db
          .prepare('SELECT * FROM deals WHERE contactId = ? ORDER BY createdAt')
          .all(contactId) as Deal[];
      },
    },

    skipLedger: {
      add(e) {
        db.prepare(
          'INSERT INTO skip_ledger (id, contactId, date, searchType, note) VALUES (@id, @contactId, @date, @searchType, @note)',
        ).run(e);
        return e;
      },
      listAll() {
        return db.prepare('SELECT * FROM skip_ledger ORDER BY date').all() as SkipLedgerEntry[];
      },
    },

    internalDnc: {
      add(number, reason, addedAt) {
        const entry: InternalDncEntry = {
          number,
          reason,
          addedAt: addedAt ?? clock().toISOString(),
        };
        db.prepare(
          'INSERT OR IGNORE INTO internal_dnc (number, reason, addedAt) VALUES (@number, @reason, @addedAt)',
        ).run(entry);
        return db
          .prepare('SELECT * FROM internal_dnc WHERE number = ?')
          .get(number) as InternalDncEntry;
      },
      has: isDnc,
      listAll() {
        return db
          .prepare('SELECT * FROM internal_dnc ORDER BY addedAt')
          .all() as InternalDncEntry[];
      },
    },

    settings: {
      get() {
        const raw = db.prepare("SELECT value FROM settings WHERE key = 'app'").pluck().get() as
          string | undefined;
        if (!raw) return structuredClone(DEFAULT_SETTINGS);
        // Merge over defaults so new settings added in later versions get sane values.
        const merged = {
          ...structuredClone(DEFAULT_SETTINGS),
          ...(JSON.parse(raw) as Partial<Settings>),
        };
        const parsed = settingsSchema.safeParse(merged);
        return parsed.success ? parsed.data : structuredClone(DEFAULT_SETTINGS);
      },
      update(patch) {
        const next = settingsSchema.parse({ ...repos.settings.get(), ...patch });
        db.prepare(
          "INSERT INTO settings (key, value) VALUES ('app', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        ).run(JSON.stringify(next));
        return next;
      },
    },

    meta: {
      get(key: MetaKey) {
        return (
          (db.prepare('SELECT value FROM meta WHERE key = ?').pluck().get(key) as string | null) ??
          null
        );
      },
      set(key: MetaKey, value) {
        db.prepare(
          'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        ).run(key, value);
      },
    },

    transaction(fn) {
      return db.transaction(fn)();
    },

    wipeAll() {
      for (const t of [
        'activities',
        'tasks',
        'deals',
        'skip_ledger',
        'phones',
        'emails',
        'contacts',
        'internal_dnc',
        'settings',
      ]) {
        db.prepare(`DELETE FROM ${t}`).run();
      }
    },
  };

  return repos;
}
