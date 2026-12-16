import { useCallback, useEffect, useMemo, useState } from 'react';
import { taskGroup, type TaskGroup } from '../../shared/tasks.ts';
import { localDateOf } from '../../shared/time.ts';
import { api, type TaskRow } from '../api.ts';
import { useApp } from '../AppContext.tsx';
import { Banner, Card, PageHeader } from '../components/ui.tsx';
import { TaskForm } from '../components/TaskForm.tsx';
import { TaskList } from '../components/TaskList.tsx';

const TABS: { key: TaskGroup; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'overdue', label: 'Overdue' },
  { key: 'upcoming', label: 'Upcoming' },
  { key: 'done', label: 'Done' },
];

const EMPTY: Record<TaskGroup, string> = {
  today: 'Nothing due today.',
  overdue: 'Nothing overdue.',
  upcoming: 'Nothing scheduled after today.',
  done: 'No finished tasks yet.',
};

export function TasksScreen() {
  const { settings, bumpData } = useApp();
  const tz = settings?.timezone ?? 'America/New_York';
  const [today] = useState(() => localDateOf(new Date(), tz));
  const [tasks, setTasks] = useState<TaskRow[] | null>(null);
  const [tab, setTab] = useState<TaskGroup>('today');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setTasks(await api.tasks());
  }, []);

  useEffect(() => {
    let live = true;
    api
      .tasks()
      .then((t) => live && setTasks(t))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : 'Could not load.'));
    return () => {
      live = false;
    };
  }, []);

  const groups = useMemo(() => {
    const g: Record<TaskGroup, TaskRow[]> = { today: [], overdue: [], upcoming: [], done: [] };
    for (const t of tasks ?? []) g[taskGroup(t, today)].push(t);
    // Most recently finished first.
    g.done.sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''));
    return g;
  }, [tasks, today]);

  async function act(fn: () => Promise<unknown>) {
    try {
      await fn();
      await load();
      setError(null);
      bumpData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
    }
  }

  const list = groups[tab];

  return (
    <>
      <PageHeader title="Tasks" />
      {error && (
        <div className="mb-4">
          <Banner tone="error">{error}</Banner>
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <section aria-label="Task lists">
          <div role="tablist" aria-label="Task lists" className="mb-4 flex flex-wrap gap-1">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={`min-h-11 rounded-lg px-4 text-sm font-medium ${
                  tab === t.key
                    ? 'bg-accent-600 text-white'
                    : 'text-gray-700 ring-1 ring-gray-300 hover:bg-gray-50 dark:text-gray-300 dark:ring-gray-700 dark:hover:bg-gray-800'
                }`}
              >
                {t.label}
                <span className="ml-2 tabular-nums opacity-80">{groups[t.key].length}</span>
              </button>
            ))}
          </div>
          <div className="rounded-xl bg-white px-5 py-2 ring-1 ring-gray-200 dark:bg-gray-900 dark:ring-gray-800">
            {tasks === null ? (
              <p className="py-4 text-sm text-gray-500">Loading…</p>
            ) : list.length === 0 ? (
              <p className="py-4 text-sm text-gray-500 dark:text-gray-400">{EMPTY[tab]}</p>
            ) : (
              <TaskList
                tasks={list}
                timeZone={tz}
                onComplete={(id) => void act(() => api.completeTask(id))}
                onReopen={(id) => void act(() => api.reopenTask(id))}
                onDelete={(id) => void act(() => api.deleteTask(id))}
              />
            )}
          </div>
        </section>
        <Card title="New task">
          <TaskForm today={today} onSaved={() => void load()} />
        </Card>
      </div>
    </>
  );
}
