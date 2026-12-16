# Pipeline

A personal residential real estate CRM and daily call tool. It runs only on this computer:
no login, no cloud, no analytics. All data lives in `data/pipeline.db`.

> Status: phase 4 of 9 (contacts, quick add, deep links, CSV intake with merging, compliance gate). Press **N**
> anywhere to quick-add a contact.

## First-time setup

1. Install **Node.js LTS** (version 22 or newer) from <https://nodejs.org>. This is the only install.
2. Get the code: `git clone https://github.com/lucaswind-studio/pipeline-crm` (or download the ZIP from GitHub).

## Start the app

- **Windows:** double-click `start.bat`.
- **Mac:** double-click `start.command`. The first time, macOS may block it: right-click it, choose **Open**, then **Open** again.

The first start installs dependencies and builds the app (a minute or two). After that it starts in a few seconds
and opens <http://127.0.0.1:5317> in your browser. Keep the window that opens; closing it stops Pipeline.

The server listens on `127.0.0.1` only, so nothing else on your network can reach it.

### Updating

Run `git pull` in the folder, then start the app as usual. The launch script reinstalls and rebuilds only if
something changed.

## Importing a batch (Intake)

Intake takes a CSV file in one of three layouts. It detects which one you dropped in:

- **Pipeline batch:** the template from Intake → _Download the Pipeline batch template_. Every column is optional
  except an address or a name. Give Claude this header row when you ask it to build a batch from your research.
- **Call list sheet:** your existing sheet (Address, Owner (skip trace), Phone 1, Phone 2, Email, Match, List price,
  DOM, Owner of record (county), More phones, More emails, Notes). Save it as CSV first. _More phones_ and
  _More emails_ cells are split on `;`. An address like `12 Palm Ln, Largo FL 33770` is split into street, city and ZIP.
- **Anything else:** pick _Custom columns_ and match each Pipeline field to a column in your file.

Before anything is saved you see the first 20 rows, every skipped row, and counts of new, duplicate and error rows.
Duplicates (same street address, phone or email as an existing contact or an earlier row) are skipped. Rows with an
`offLimitsReason` import as off-limits. Imported contacts never carry an MLS check date: each one must be verified on
the day you call. Numbers on your internal do-not-call list stay blocked after any re-import.

## The compliance gate

An expired contact reaches the call queue only when all of these hold:

1. Its MLS status was verified **today** (local date) and is Expired or Canceled. The check goes stale at midnight.
   Active, Pending, Temporarily Off-Market and Withdrawn Conditional show "Represented — do not solicit". Use
   **Verify today** to check many at once.
2. The owner of record is entered (PCPAO).
3. If the owner is an LLC, its officers are entered (Sunbiz).
4. It has at least one number that isn't on your internal do-not-call list, and no off-limits reason.

Skip tracing is only allowed when the planned call date is within two days, and every skip logs a credit. The DNC tick
per number is advisory: unticked numbers show an amber warning but don't block. Do Not Contact removes a contact from
every queue. Texting needs recorded consent on that number; DNC clearance is never consent.

## Backups

- **Automatic:** once a day the database is copied to `data/backups/pipeline-YYYY-MM-DD.db`. The newest 14 are kept.
  The dashboard shows when the last backup ran.
- **Manual:** Settings → Data and backups → **Back up now**, **Export all data (JSON)**, **Import backup (JSON)**.
- **Restore from a daily copy:** close Pipeline, copy the backup file over `data/pipeline.db`
  (delete `pipeline.db-wal` and `pipeline.db-shm` if present), and start again.
- Importing a JSON backup replaces all current data. Pipeline saves a copy of the current database first.
- `data/` is never committed to git. Copy `data/backups` to an external drive now and then: a backup on the same
  disk doesn't protect against a dead disk.

## Development

```
npm install
npm run dev        # API on :5317 + Vite on :5173 with hot reload
npm run check      # typecheck + lint + tests
```

Layout: `src/shared` (types and business rules as pure functions), `src/server` (Fastify, SQLite, repositories),
`src/client` (React UI), `tests` (Vitest).

## Known limits

- Single computer. No phone app and no sync.
- Does not scrub against the National or Florida Do Not Call lists. Do that outside the app before calling, and
  confirm requirements with your broker at 1 Palm.
