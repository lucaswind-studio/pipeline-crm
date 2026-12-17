# Pipeline

A personal residential real estate CRM and daily call tool. It runs only on this computer:
no login, no cloud, no analytics. All data lives in `data/pipeline.db`.

The daily loop: **Intake** (import a batch) → **prep checklist** per contact → **Call Queue** → log the outcome →
follow-up. Press **N** anywhere to quick-add a contact.

## First-time setup

1. Install **Node.js LTS** (version 22 or newer) from <https://nodejs.org>. This is the only install.
2. Get the code: `git clone https://github.com/lucaswind-studio/pipeline-crm` (or download the ZIP from GitHub).
   On Windows, keep the folder **outside OneDrive** (for example `C:\Users\<you>\Projects\pipeline-crm`) so OneDrive
   doesn't try to sync the database while it's open.

## Start the app

- **Windows:** double-click `start.bat`.
- **Mac:** double-click `start.command`. The first time, macOS may block it: right-click it, choose **Open**, then **Open** again.

The first start installs dependencies and builds the app (a minute or two). After that it starts in a few seconds
and opens <http://127.0.0.1:5317> in your browser. Keep the window that opens; closing it stops Pipeline.

The server listens on `127.0.0.1` only, so nothing else on your network can reach it.

### Desktop shortcut (Windows)

Double-click **`Create desktop shortcut.bat`** once. It puts a **Pipeline** icon on your Desktop and in the Start menu
(right-click it there to pin it to Start or the taskbar). Clicking it:

1. gets the latest version from GitHub if you're online (skipped quietly when offline),
2. installs and rebuilds only if something changed,
3. starts Pipeline in a minimized window and opens the app in its own Chrome window, without tabs or an address bar
   (Edge if Chrome isn't installed, otherwise your default browser).

If Pipeline is already running, the icon just opens the app window again. If the running copy is on older code, it's
closed and the new version starts; an old `start.bat` window may then show "could not start" and can be closed. Your
data is always current: it lives in `data/pipeline.db`, which updates never touch.

### Updating

The desktop shortcut updates by itself. Without it: close the Pipeline window, run `git pull` in the folder, then
start the app as usual. The launch script reinstalls and
rebuilds only if something changed. Your data in `data/` is never touched by an update.

### Demo data

Settings → Data and backups → **Load demo data** adds 22 clearly fake contacts (555 numbers, "Demo" names) with
history, tasks and deals so every screen has something to show. **Clear demo data** removes them and everything
attached to them, and nothing else.

## Contacts

Search by name, address, owner, MLS number, phone or email; filter by type and stage. The list stays fast with
thousands of contacts. A contact's screen has every field, the prep checklist, the activity timeline, tasks, deals,
and plain links that open in a new tab: PCPAO (searches the property address), Sunbiz (searches the LLC name), Skip
Genie and Matrix (home pages). Phone numbers are `tel:` links and emails are `mailto:` links; the app never dials,
texts or emails on its own. Contacts are archived, never deleted.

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

## The call queue

**Call Queue** shows one contact at a time, in this order: overdue follow-ups, call-backs due today, new expireds
(most recent expiry first), then the rest by fewest attempts. Only contacts that pass the compliance gate appear.
Buyers and sphere contacts enter this queue only when a follow-up is due; the **Sphere** tab lists sphere contacts
past their touch cadence (30 days unless set on the contact).

The big button is a plain `tel:` link; the app never dials for you. After the call, press **1–9** (or click) to log
the outcome:

| Key | Outcome                            | What happens                                                                                                                                                 |
| --- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1–3 | No answer, Voicemail, Wrong number | Next try in 2 days at your default time. After 6 tries with no conversation: Long-Term Follow-Up in 90 days. Wrong number relabels that number and skips it. |
| 4   | Conversation                       | In Conversation, follow-up in 2 days                                                                                                                         |
| 5   | Not interested                     | Long-Term Follow-Up in 90 days (buyers: Lost)                                                                                                                |
| 6   | Appointment set                    | Listing Appointment Set (buyers: Showing), optional date and time                                                                                            |
| 7   | Call back later                    | Asks for a date and time, required                                                                                                                           |
| 8   | Relisted elsewhere                 | Marked Active, follow-up in 6 months                                                                                                                         |
| 9   | Do not call                        | Asks to confirm, then adds every number to the internal do-not-call list and sets Do Not Contact                                                             |

Keys are ignored while you type a note. **Skip for now** moves on without logging. Contacts you've handled stay out of
view until you reload the page.

## Pipeline board

**Pipeline board** shows every expired listing on six lines: **Not contacted → Contacted → Conversation →
Appointment → On Market → Sold**. Drag a card to another line, or use the menu on the card (works with the keyboard
too). Click the address to open the contact.

Not every property gets a cold call. When you email or mail a letter instead, press **Emailed** or **Mailed** on the
card: it logs the email or letter on the contact's timeline, sets the last-contact date, and moves a Not contacted card
to Contacted. Logging an email, letter or text from the contact page does the same. Only dials count as call attempts,
so an email doesn't use up the 6-try calling cadence.

| Line          | Stages on it                                                                             |
| ------------- | ---------------------------------------------------------------------------------------- |
| Not contacted | New, Prep                                                                                |
| Contacted     | Attempting, Long-Term Follow-Up (tagged "Long-term")                                     |
| Conversation  | In Conversation                                                                          |
| Appointment   | Listing Appointment Set, Listing Appointment Held, Agreement Signed (tagged on the card) |
| On Market     | On Market                                                                                |
| Sold          | Sold                                                                                     |

Cards also move on their own: logging a call outcome, a conversation or an appointment moves them forward, and closing
a listing-side deal tied to the contact moves it to Sold. Logging a call, email or conversation with someone already
signed, on the market or sold never moves the card back. Dead, Do Not Contact, buyers and sphere contacts aren't on the
board. Moving a card by hand only changes its stage; it doesn't log an activity, so it doesn't change the dashboard
counts.

## Skip Genie credits

Settings shows credits used this billing cycle, the cycle dates (restarting on your renewal day each month), a
warning at 90% used, your pacing plan, and every search this cycle. Searches marked from a contact's prep checklist are
logged automatically; log searches made outside the app by hand. The renewal date is set to the 14th; change it in
Settings if your billing date moves.

## Tasks

**Tasks** has four lists: Today, Overdue, Upcoming and Done. A task has a due date, an optional time, a priority, an
optional contact link, and an optional repeat (daily, weekdays, weekly or monthly, every N). Ticking off a repeating
task creates the next one, always after today, so finishing a late task doesn't create another late one. You can also
add tasks from a contact's screen.

## Calendar export (email reminders through Google Calendar)

The app never talks to Google. It writes a `.ics` file that you import yourself.

**What's in the file:** open tasks, follow-ups, call-backs and appointments in the chosen range (next 30 days by
default). Items with no time are set at 9:00 AM (change it in Settings), and every event lasts 30 minutes. Titles start
with `[Pipeline]`. The description holds the contact's name and the task only, never the address. Phone numbers are
added only if you turn that on in Settings; it's off by default because imported events live in Google's cloud.
Automatic retry dates for expireds you haven't reached yet (New, Prep, Attempting) are left out on purpose: the call
queue handles those, and they would flood your calendar.

**One-time setup in Google Calendar (on a computer):**

1. In Google Calendar, next to **Other calendars** click **+** → **Create new calendar**. Name it `Pipeline`.
2. Open that calendar's **Settings and sharing** → **Event notifications** → add **Email**, 30 minutes before (or what
   you prefer). This is what sends the reminder emails. The file has no alarms of its own because Google ignores them.
3. In Pipeline, go to **Settings → Calendar export** and click **Export calendar (.ics)**.
4. In Google Calendar: **Settings** (gear) → **Import & export** → choose `pipeline.ics` → **Add to calendar:
   Pipeline** → **Import**.
5. Test with one event first: export when you have a single task, import it, and check that the reminder email arrives.
   Then change that task's time, export and import again, and check that the event moved rather than doubled.

**Updating:** export and import again whenever things change (the dashboard will remind you when the last export is
over 3 days old or items changed). Every event keeps the same ID between exports, so a re-import updates it rather
than adding a copy. Re-importing never removes events: if you finish or cancel something, delete that event in Google
yourself.

**Gmail filter for the reminder emails:**

1. In Gmail, click the search options icon in the search bar.
2. **From:** `calendar-notification@google.com`. **Subject:** `[Pipeline]`.
3. Click **Create filter**, tick **Apply the label** and pick the label you want (for example "Updates"). Tick **Also
   apply filter to matching conversations** if you like, then **Create filter**.

The app can't create Gmail filters for you; these steps are manual.

## Deals & Income

Add a deal when a contract is signed. Take-home is always **sale price × commission % × your split %**, and every deal
shows that math (for example `$375,000 × 2.5% × 50% = $4,687.50`). Commission and split start from your Settings
defaults and can be changed per deal.

Only **closed** deals count as income, by their closed date. Pending deals are shown muted and never counted; deals that
fell through are ignored. The summary shows this calendar year's closed take-home against your yearly goal, this
quarter's against its target, and the pending total. Marking a deal closed adds a Closing entry to the contact's
timeline, and a buyer contact moves to the Closed stage. A closed date can't be in the future.

## Dashboard

- **Streak:** consecutive weekdays with at least your daily dial minimum (10 by default). Weekends neither count nor
  break it, and holidays count as normal weekdays. Today never breaks the streak while it's in progress.
- **Income:** this calendar year's closed take-home against your yearly goal, this quarter's against its target, and
  pending deals shown in gray, not counted.
- **This week (Monday to Sunday):** live conversations, listing appointments held, open houses and sphere calls
  against your weekly targets, plus dials, appointments set, agreements signed and closings. A live conversation is a
  dial with a live outcome (anything but no answer, voicemail or wrong number) or a conversation you logged. Use
  **+ Log open house** on the dashboard; log appointments held and agreements signed on the contact's screen.
- **Last 4 weeks funnel:** dials → conversations → appointments set → agreements → closings, with each step's rate
  against the one above. The lowest rate is marked "Weakest step". No outside benchmarks.
- **Closings** are counted from deals that are closed now, by closed date, not from the Closing entries in the
  activity log. A deal moved back to pending drops out of every count; its Closing entry stays in the timeline as
  history.
- Banners appear for a missing recent backup and for a calendar export that is older than 3 days or out of date.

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

- Single computer. No phone app and no sync. Pipeline runs only while its window is open and the computer is awake.
- No connections to Matrix, Skip Genie, PCPAO, Sunbiz or Gmail. Data comes in by CSV import or typing.
- Verify today shows 100 contacts at a time (**Show 100 more**); Select all still covers every one.
- Calendar re-imports update events but never delete them; remove finished or cancelled events in Google by hand.
- Does not scrub against the National or Florida Do Not Call lists. Do that outside the app before calling, and
  confirm requirements with your broker at 1 Palm.
