import type Database from 'better-sqlite3';

/**
 * Ordered migrations. Each runs once, inside a transaction, and bumps PRAGMA user_version.
 * Never edit a migration that has shipped; add a new one.
 */
const MIGRATIONS: string[] = [
  // 1: full v1 data model
  `
  CREATE TABLE contacts (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    tags TEXT NOT NULL DEFAULT '[]',
    archived INTEGER NOT NULL DEFAULT 0,
    isDemo INTEGER NOT NULL DEFAULT 0,
    firstName TEXT NOT NULL DEFAULT '',
    lastName TEXT NOT NULL DEFAULT '',
    mailingAddress TEXT,
    propertyAddress TEXT,
    addressKey TEXT,
    city TEXT,
    zip TEXT,
    mlsNumber TEXT,
    mlsStatus TEXT,
    mlsStatusCheckedAt TEXT,
    statusDate TEXT,
    lastListPrice REAL,
    dom INTEGER,
    priceDropCount INTEGER,
    listingAgent TEXT,
    listingOffice TEXT,
    ownerOfRecord TEXT,
    ownerMailingAddress TEXT,
    isLLC INTEGER NOT NULL DEFAULT 0,
    llcOfficers TEXT,
    lastSalePrice REAL,
    lastSaleDate TEXT,
    homestead INTEGER,
    floodOrEvacZone TEXT,
    permitsNote TEXT,
    skipOwnerName TEXT,
    skipMatch TEXT,
    skipTracedAt TEXT,
    skipType TEXT,
    plannedCallBy TEXT,
    trueValueLow REAL,
    trueValueHigh REAL,
    verdict TEXT,
    whyItFailed TEXT,
    valueAddAngle TEXT,
    opener TEXT,
    notes TEXT,
    offLimitsReason TEXT,
    letterSentAt TEXT,
    emailSentAt TEXT,
    agreementSigned INTEGER NOT NULL DEFAULT 0,
    agreementSignedAt TEXT,
    budgetMin REAL,
    budgetMax REAL,
    areas TEXT,
    timeline TEXT,
    relationship TEXT,
    personalRelationship TEXT,
    desiredTouchCadenceDays INTEGER,
    stage TEXT NOT NULL,
    source TEXT,
    batchId TEXT,
    lastContactedAt TEXT,
    nextFollowUpAt TEXT,
    attemptCount INTEGER NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );
  CREATE INDEX idx_contacts_type_stage ON contacts(type, stage) WHERE archived = 0;
  CREATE INDEX idx_contacts_followup ON contacts(nextFollowUpAt) WHERE archived = 0;
  CREATE INDEX idx_contacts_address ON contacts(addressKey);
  CREATE INDEX idx_contacts_name ON contacts(lastName, firstName);
  CREATE INDEX idx_contacts_batch ON contacts(batchId);
  CREATE INDEX idx_contacts_demo ON contacts(isDemo);

  CREATE TABLE phones (
    id TEXT PRIMARY KEY,
    contactId TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    position INTEGER NOT NULL DEFAULT 0,
    number TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'manual',
    dncChecked INTEGER NOT NULL DEFAULT 0,
    dncCheckedAt TEXT,
    textConsent INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX idx_phones_contact ON phones(contactId);
  CREATE INDEX idx_phones_number ON phones(number);

  CREATE TABLE emails (
    id TEXT PRIMARY KEY,
    contactId TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    position INTEGER NOT NULL DEFAULT 0,
    address TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX idx_emails_contact ON emails(contactId);
  CREATE INDEX idx_emails_address ON emails(address COLLATE NOCASE);

  -- Internal do-not-call list. Keyed by number so it survives contact deletes and re-imports.
  CREATE TABLE internal_dnc (
    number TEXT PRIMARY KEY,
    reason TEXT,
    addedAt TEXT NOT NULL
  );

  CREATE TABLE activities (
    id TEXT PRIMARY KEY,
    contactId TEXT REFERENCES contacts(id) ON DELETE SET NULL,
    timestamp TEXT NOT NULL,
    kind TEXT NOT NULL,
    outcome TEXT,
    notes TEXT
  );
  CREATE INDEX idx_activities_contact ON activities(contactId, timestamp);
  CREATE INDEX idx_activities_time ON activities(timestamp, kind);

  CREATE TABLE tasks (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    dueDate TEXT NOT NULL,
    dueTime TEXT,
    priority TEXT NOT NULL DEFAULT 'normal',
    status TEXT NOT NULL DEFAULT 'open',
    contactId TEXT REFERENCES contacts(id) ON DELETE SET NULL,
    recurrence TEXT,
    completedAt TEXT,
    createdAt TEXT NOT NULL
  );
  CREATE INDEX idx_tasks_due ON tasks(status, dueDate);
  CREATE INDEX idx_tasks_contact ON tasks(contactId);

  CREATE TABLE deals (
    id TEXT PRIMARY KEY,
    contactId TEXT REFERENCES contacts(id) ON DELETE SET NULL,
    side TEXT NOT NULL,
    salePrice REAL NOT NULL,
    commissionPct REAL NOT NULL,
    splitPct REAL NOT NULL DEFAULT 50,
    status TEXT NOT NULL DEFAULT 'pending',
    closedDate TEXT,
    createdAt TEXT NOT NULL
  );
  CREATE INDEX idx_deals_status ON deals(status, closedDate);

  CREATE TABLE skip_ledger (
    id TEXT PRIMARY KEY,
    contactId TEXT REFERENCES contacts(id) ON DELETE SET NULL,
    date TEXT NOT NULL,
    searchType TEXT NOT NULL,
    note TEXT
  );
  CREATE INDEX idx_skip_date ON skip_ledger(date);

  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE meta (
    key TEXT PRIMARY KEY,
    value TEXT
  );
  `,
  // 2: Skip Genie renews on the 14th. Replace the old placeholder only if it was never changed.
  `
  UPDATE settings
     SET value = json_set(value, '$.skipGenieRenewalDate', '2026-12-14')
   WHERE key = 'app' AND json_extract(value, '$.skipGenieRenewalDate') = '2026-12-16';
  `,
];

export const SCHEMA_VERSION = MIGRATIONS.length;

export function migrate(db: Database.Database): void {
  const current = db.pragma('user_version', { simple: true }) as number;
  for (let v = current; v < MIGRATIONS.length; v++) {
    const sql = MIGRATIONS[v];
    if (sql === undefined) continue;
    db.transaction(() => {
      db.exec(sql);
      db.pragma(`user_version = ${v + 1}`);
    })();
  }
}
