# Pipeline

A personal residential real estate CRM and daily call tool. It runs only on this computer:
no login, no cloud, no analytics. All data lives in `data/pipeline.db`.

> Status: phase 2 of 9 (contacts, activity log, quick add, deep links). Press **N** anywhere to quick-add a contact.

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
