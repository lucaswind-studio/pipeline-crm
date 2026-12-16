import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../AppContext.tsx';
import { api, type Dashboard } from '../api.ts';
import { Banner, Button, Card, PageHeader, ProgressBar } from '../components/ui.tsx';
import { TaskList } from '../components/TaskList.tsx';
import { money, relativeTime, shortDate } from '../format.ts';

const STALE_BACKUP_MS = 36 * 60 * 60 * 1000;

export function DashboardScreen() {
  const { status, settings, dataVersion, bumpData } = useApp();
  const [now] = useState(() => Date.now());
  const tz = settings?.timezone ?? 'America/New_York';
  const [d, setD] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => setD(await api.dashboard()), []);

  useEffect(() => {
    let live = true;
    api
      .dashboard()
      .then((r) => live && setD(r))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : 'Could not load.'));
    return () => {
      live = false;
    };
  }, [dataVersion]);

  const lastBackup = status?.lastBackupAt ?? null;
  const backupStale =
    status !== null && (!lastBackup || now - Date.parse(lastBackup) > STALE_BACKUP_MS);
  const cal = d?.calendar;
  const calendarBanner =
    cal &&
    (cal.changedSinceExport || (cal.stale && (cal.lastExportAt !== null || cal.upcoming > 0)));

  async function taskAct(fn: () => Promise<unknown>) {
    try {
      await fn();
      await load();
      bumpData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
    }
  }

  return (
    <>
      <PageHeader title="Dashboard">
        <Link
          to="/queue"
          className="inline-flex min-h-11 items-center rounded-lg bg-accent-600 px-5 text-sm font-medium text-white hover:bg-accent-700"
        >
          Start calling{d ? ` (${d.queueCount})` : ''}
        </Link>
      </PageHeader>
      <div className="space-y-6">
        {error && <Banner tone="error">{error}</Banner>}
        {backupStale && (
          <Banner tone="warn">
            No backup in the last day and a half.{' '}
            <Link className="underline" to="/settings#data">
              Back up now
            </Link>
            .
          </Banner>
        )}
        {calendarBanner && cal && (
          <Banner tone="warn">
            {cal.lastExportAt === null
              ? `You have ${cal.upcoming} upcoming calendar ${cal.upcoming === 1 ? 'item' : 'items'} and haven't exported them yet.`
              : cal.changedSinceExport
                ? 'Upcoming tasks or follow-ups changed since your last calendar export.'
                : `Last calendar export was ${relativeTime(cal.lastExportAt, tz)}.`}{' '}
            <Link className="underline" to="/settings">
              Export calendar
            </Link>
            .
          </Banner>
        )}
        {status?.demoLoaded && (
          <Banner>
            Demo data is loaded. Clear it in{' '}
            <Link className="underline" to="/settings#data">
              Settings
            </Link>{' '}
            before you import real contacts.
          </Banner>
        )}

        {d === null ? (
          <p className="text-sm text-gray-500">Loading…</p>
        ) : (
          <>
            <div className="grid gap-6 md:grid-cols-2">
              <StreakCard d={d} />
              <IncomeCard d={d} />
            </div>
            <ScoreboardCard
              d={d}
              tz={tz}
              onOpenHouse={() =>
                void taskAct(() =>
                  api.logActivity({ contactId: null, kind: 'open_house', notes: null }),
                )
              }
            />
            <div className="grid gap-6 md:grid-cols-2">
              <FunnelCard d={d} tz={tz} />
              <div className="space-y-6">
                <Card
                  title="Due today"
                  action={
                    <Link
                      to="/tasks"
                      className="text-sm font-medium text-accent-700 underline dark:text-accent-500"
                    >
                      All tasks
                    </Link>
                  }
                >
                  {d.tasks.overdue > 0 && (
                    <p className="mb-2 text-sm text-amber-800 dark:text-amber-300">
                      {d.tasks.overdue} overdue.{' '}
                      <Link to="/tasks" className="underline">
                        See them
                      </Link>
                      .
                    </p>
                  )}
                  {d.tasks.dueToday.length === 0 ? (
                    <p className="text-sm text-gray-500 dark:text-gray-400">Nothing due today.</p>
                  ) : (
                    <TaskList
                      tasks={d.tasks.dueToday}
                      timeZone={tz}
                      onComplete={(id) => void taskAct(() => api.completeTask(id))}
                      onReopen={(id) => void taskAct(() => api.reopenTask(id))}
                    />
                  )}
                </Card>
                <Card title="Skip Genie today">
                  <p className="text-sm">
                    <span className="text-2xl font-semibold tabular-nums">{d.skip.usedToday}</span>{' '}
                    used today ·{' '}
                    <span
                      className={
                        d.skip.warn ? 'font-medium text-amber-700 dark:text-amber-400' : ''
                      }
                    >
                      {d.skip.remaining} of {d.skip.allowance} left this cycle
                    </span>
                  </p>
                </Card>
              </div>
            </div>
          </>
        )}

        <p className="text-xs text-gray-500 dark:text-gray-400">
          {status ? `${status.contactCount.toLocaleString()} contacts · ` : ''}Last backed up{' '}
          {relativeTime(lastBackup, tz)}
        </p>
      </div>
    </>
  );
}

function StreakCard({ d }: { d: Dashboard }) {
  const s = d.streak;
  return (
    <Card title="Daily streak">
      <div className="flex items-center gap-4">
        <span
          aria-hidden="true"
          className={`text-5xl ${s.current > 0 ? '' : 'opacity-30 grayscale'}`}
        >
          🔥
        </span>
        <div>
          <p className="text-3xl font-semibold tabular-nums">
            {s.current}{' '}
            <span className="text-base font-normal text-gray-500">
              {s.current === 1 ? 'weekday' : 'weekdays'}
            </span>
          </p>
          <p className="text-sm text-gray-500 dark:text-gray-400">Longest: {s.longest}</p>
        </div>
      </div>
      <div className="mt-4">
        <div className="mb-1 flex justify-between text-sm">
          <span>Today</span>
          <span className="tabular-nums">
            {s.todayDials} / {s.minimum} dials
          </span>
        </div>
        <ProgressBar
          value={s.todayDials}
          max={s.minimum}
          label="Dials today toward the daily minimum"
        />
        <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
          {!s.isWeekday
            ? "Weekend: it doesn't count toward or break your streak."
            : s.todayMet
              ? 'Today counts.'
              : `${s.minimum - s.todayDials} more ${s.minimum - s.todayDials === 1 ? 'dial' : 'dials'} to keep the streak going.`}
        </p>
      </div>
    </Card>
  );
}

function IncomeCard({ d }: { d: Dashboard }) {
  const i = d.income;
  const q = `Q${i.quarter + 1}`;
  return (
    <Card
      title="Income (take-home, closed only)"
      action={
        <Link
          to="/deals"
          className="text-sm font-medium text-accent-700 underline dark:text-accent-500"
        >
          Deals
        </Link>
      }
    >
      <div className="mb-1 flex justify-between text-sm">
        <span>{i.year} so far</span>
        <span className="tabular-nums">
          {money(i.ytd)} / {money(i.yearlyGoal)}
        </span>
      </div>
      <ProgressBar
        value={i.ytd}
        max={i.yearlyGoal}
        label={`${i.year} take-home toward yearly goal`}
      />
      <div className="mt-4 mb-1 flex justify-between text-sm">
        <span>{q}</span>
        <span className="tabular-nums">
          {money(i.quarterClosed)} / {money(i.quarterTarget)}
        </span>
      </div>
      <ProgressBar
        value={i.quarterClosed}
        max={i.quarterTarget}
        label={`${q} take-home toward target`}
      />
      <p className="mt-4 text-sm text-gray-400 dark:text-gray-500">
        Pending, not counted: <span className="tabular-nums">{money(i.pending)}</span> (
        {i.pendingCount})
      </p>
    </Card>
  );
}

function ScoreboardCard({
  d,
  tz,
  onOpenHouse,
}: {
  d: Dashboard;
  tz: string;
  onOpenHouse: () => void;
}) {
  const c = d.week.counts;
  return (
    <Card
      title={`This week (${shortDate(d.week.from, tz)} – ${shortDate(d.week.to, tz)})`}
      action={
        <Button variant="ghost" onClick={onOpenHouse}>
          + Log open house
        </Button>
      }
    >
      <div className="grid gap-5 sm:grid-cols-2">
        {d.week.scoreboard.map((r) => (
          <div key={r.key}>
            <div className="mb-1 flex justify-between text-sm">
              <span>{r.label}</span>
              <span className="tabular-nums">
                {r.value} / {r.target}
              </span>
            </div>
            <ProgressBar value={r.value} max={r.target} label={`${r.label} this week`} />
          </div>
        ))}
      </div>
      <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-gray-100 pt-4 text-sm sm:grid-cols-4 dark:border-gray-800">
        {(
          [
            ['Dials', c.dials],
            ['Appointments set', c.appointmentsSet],
            ['Agreements signed', c.agreements],
            ['Closings', c.closings],
          ] as const
        ).map(([label, v]) => (
          <div key={label}>
            <dt className="text-xs text-gray-500 dark:text-gray-400">{label}</dt>
            <dd className="text-xl font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

function FunnelCard({ d, tz }: { d: Dashboard; tz: string }) {
  const max = Math.max(1, ...d.funnel.steps.map((s) => s.value));
  return (
    <Card title="Last 4 weeks">
      <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
        {shortDate(d.funnel.from, tz)} – {shortDate(d.funnel.to, tz)}. Rate = share of the step
        above.
      </p>
      <ol className="space-y-3">
        {d.funnel.steps.map((s) => (
          <li key={s.label}>
            <div className="mb-1 flex items-center justify-between gap-2 text-sm">
              <span>
                {s.label}
                {s.weakest && (
                  <span className="ml-2 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-200">
                    Weakest step
                  </span>
                )}
              </span>
              <span className="tabular-nums">
                {s.value}
                {s.rate !== null && (
                  <span className="ml-2 text-gray-500">
                    {(s.rate * 100).toFixed(s.rate < 0.1 ? 1 : 0)}%
                  </span>
                )}
              </span>
            </div>
            <ProgressBar
              value={s.value}
              max={max}
              label={`${s.label}, last 4 weeks`}
              tone={s.weakest ? 'warn' : 'accent'}
            />
          </li>
        ))}
      </ol>
    </Card>
  );
}
