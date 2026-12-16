import type { Repositories } from '../repos/types.ts';
import type { Task } from '../../shared/types.ts';
import { taskCreateSchema, taskPatchSchema } from '../../shared/validation.ts';
import { compareTasks, nextDueDate } from '../../shared/tasks.ts';
import { localDateOf } from '../../shared/time.ts';
import { displayName } from '../../shared/contact.ts';
import { newId } from '../../shared/id.ts';
import { HttpError, parse } from './contacts.ts';

export interface TaskRow extends Task {
  contactName: string | null;
}

export function createTaskService(repos: Repositories, clock: () => Date) {
  const today = () => localDateOf(clock(), repos.settings.get().timezone);
  const checkContact = (id: string | null | undefined) => {
    if (id && !repos.contacts.get(id)) throw new HttpError(400, 'That contact does not exist');
  };
  const must = (id: string) => {
    const t = repos.tasks.get(id);
    if (!t) throw new HttpError(404, 'Task not found');
    return t;
  };

  return {
    list(): TaskRow[] {
      const names = new Map<string, string>();
      const tasks = repos.tasks.listAll().sort(compareTasks);
      return tasks.map((t) => {
        let contactName: string | null = null;
        if (t.contactId) {
          if (!names.has(t.contactId)) {
            const c = repos.contacts.get(t.contactId);
            names.set(t.contactId, c ? displayName(c) : '');
          }
          contactName = names.get(t.contactId) || null;
        }
        return { ...t, contactName };
      });
    },

    create(body: unknown): Task {
      const b = parse(taskCreateSchema, body);
      checkContact(b.contactId);
      return repos.tasks.add({
        id: newId(),
        title: b.title,
        dueDate: b.dueDate,
        dueTime: b.dueTime ?? null,
        priority: b.priority ?? 'normal',
        status: 'open',
        contactId: b.contactId ?? null,
        recurrence: b.recurrence ?? null,
        completedAt: null,
        createdAt: clock().toISOString(),
      });
    },

    update(id: string, body: unknown): Task {
      must(id);
      const b = parse(taskPatchSchema, body);
      checkContact(b.contactId);
      const patch = Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined));
      return repos.tasks.update(id, patch) as Task;
    },

    /** Mark done. A recurring task also creates its next open instance. */
    complete(id: string): { done: Task; next: Task | null } {
      const t = must(id);
      if (t.status === 'done') return { done: t, next: null };
      return repos.transaction(() => {
        const done = repos.tasks.update(id, {
          status: 'done',
          completedAt: clock().toISOString(),
        }) as Task;
        let next: Task | null = null;
        if (t.recurrence) {
          next = repos.tasks.add({
            ...t,
            id: newId(),
            dueDate: nextDueDate(t.dueDate, t.recurrence, today()),
            status: 'open',
            completedAt: null,
            createdAt: clock().toISOString(),
          });
        }
        return { done, next };
      });
    },

    reopen(id: string): Task {
      must(id);
      return repos.tasks.update(id, { status: 'open', completedAt: null }) as Task;
    },

    remove(id: string): void {
      if (!repos.tasks.remove(id)) throw new HttpError(404, 'Task not found');
    },
  };
}
