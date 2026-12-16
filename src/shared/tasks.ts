import type { LocalDate, Recurrence, Task } from './types.ts';
import { addDays, isWeekday } from './time.ts';

function addMonths(date: LocalDate, months: number): LocalDate {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10);
}

function step(date: LocalDate, r: Recurrence): LocalDate {
  const n = Math.max(1, Math.floor(r.interval));
  switch (r.freq) {
    case 'daily':
      return addDays(date, n);
    case 'weekly':
      return addDays(date, 7 * n);
    case 'monthly':
      return addMonths(date, n);
    case 'weekdays': {
      let d = date;
      for (let i = 0; i < n; i++) {
        d = addDays(d, 1);
        while (!isWeekday(d)) d = addDays(d, 1);
      }
      return d;
    }
  }
}

/**
 * Due date of the next instance when a recurring task is completed: at least one step after
 * the current due date, and after today, so finishing an overdue task doesn't create another
 * overdue one.
 */
export function nextDueDate(dueDate: LocalDate, r: Recurrence, today: LocalDate): LocalDate {
  let d = step(dueDate, r);
  for (let guard = 0; d <= today && guard < 1000; guard++) d = step(d, r);
  return d;
}

export type TaskGroup = 'overdue' | 'today' | 'upcoming' | 'done';

export function taskGroup(t: Pick<Task, 'status' | 'dueDate'>, today: LocalDate): TaskGroup {
  if (t.status === 'done') return 'done';
  if (t.dueDate < today) return 'overdue';
  if (t.dueDate === today) return 'today';
  return 'upcoming';
}

const PRIORITY_RANK = { high: 0, normal: 1, low: 2 } as const;

/** Earliest first; within a day, timed before untimed, then by priority. */
export function compareTasks(a: Task, b: Task): number {
  if (a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
  const at = a.dueTime ?? '99:99';
  const bt = b.dueTime ?? '99:99';
  if (at !== bt) return at < bt ? -1 : 1;
  return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
}

export const RECURRENCE_LABEL: Record<Recurrence['freq'], string> = {
  daily: 'day',
  weekdays: 'weekday',
  weekly: 'week',
  monthly: 'month',
};

export function recurrenceText(r: Recurrence | null): string | null {
  if (!r) return null;
  const unit = RECURRENCE_LABEL[r.freq];
  return r.interval > 1 ? `Every ${r.interval} ${unit}s` : `Every ${unit}`;
}
