import type { Repositories } from '../repos/types.ts';
import type { Task } from '../../shared/types.ts';
import { addDays, localDateOf } from '../../shared/time.ts';
import { zonedInstant } from '../../shared/cadence.ts';
import { incomeSummary, type IncomeSummary } from '../../shared/income.ts';
import {
  countPeriod,
  funnel,
  scoreboard,
  streak,
  weekStart,
  type Counts,
  type FunnelStep,
  type ScoreRow,
  type Streak,
} from '../../shared/stats.ts';
import { skipStatus } from '../../shared/skip.ts';
import { buildQueue } from '../../shared/queue.ts';
import { compareTasks } from '../../shared/tasks.ts';
import { displayName } from '../../shared/contact.ts';
import type { Clock } from '../../shared/compliance.ts';
import { createCalendarService, type CalendarStatus } from './calendar.ts';

export interface Dashboard {
  today: string;
  streak: Streak;
  income: IncomeSummary;
  week: { from: string; to: string; counts: Counts; scoreboard: ScoreRow[] };
  funnel: { from: string; to: string; steps: FunnelStep[] };
  tasks: { dueToday: (Task & { contactName: string | null })[]; overdue: number };
  skip: { usedToday: number; used: number; remaining: number; allowance: number; warn: boolean };
  calendar: CalendarStatus;
  queueCount: number;
}

export function createDashboardService(repos: Repositories, clock: () => Date) {
  const calendar = createCalendarService(repos, clock);
  return {
    get(): Dashboard {
      const s = repos.settings.get();
      const tz = s.timezone;
      const now = clock();
      const clk: Clock = { now, timeZone: tz };
      const today = localDateOf(now, tz);

      const wk = weekStart(today);
      const funnelFrom = addDays(today, -27); // trailing 4 weeks, today included
      const from = wk < funnelFrom ? wk : funnelFrom;
      const acts = repos.activities.listBetween(
        zonedInstant(from, '00:00', tz),
        zonedInstant(addDays(today, 1), '00:00', tz),
      );
      const deals = repos.deals.listAll();
      const types = repos.contacts.typeMap();
      const weekCounts = countPeriod(acts, deals, types, wk, today, tz);
      const funnelCounts = countPeriod(acts, deals, types, funnelFrom, today, tz);

      const dialDates = repos.activities.dialTimestamps().map((t) => localDateOf(t, tz));

      const open = repos.tasks.listAll().filter((t) => t.status === 'open');
      const dueToday = open
        .filter((t) => t.dueDate === today)
        .sort(compareTasks)
        .map((t) => {
          const c = t.contactId ? repos.contacts.get(t.contactId) : null;
          return { ...t, contactName: c ? displayName(c) : null };
        });

      const sk = skipStatus(repos.skipLedger.listAll(), s, today);
      const all = repos.contacts.listAll();
      const contacts = all.filter((c) => !c.archived);

      return {
        today,
        streak: streak(dialDates, s.dailyDialMinimum, today),
        income: incomeSummary(deals, s, today),
        week: {
          from: wk,
          to: addDays(wk, 6),
          counts: weekCounts,
          scoreboard: scoreboard(weekCounts, s.weeklyTargets),
        },
        funnel: { from: funnelFrom, to: today, steps: funnel(funnelCounts) },
        tasks: { dueToday, overdue: open.filter((t) => t.dueDate < today).length },
        skip: {
          usedToday: sk.usedToday,
          used: sk.used,
          remaining: sk.remaining,
          allowance: sk.allowance,
          warn: sk.warn,
        },
        calendar: calendar.status(all),
        queueCount: buildQueue(contacts, repos.activities.lastDials(), clk, 'main').length,
      };
    },
  };
}
