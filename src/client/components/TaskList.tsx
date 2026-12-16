import { Link } from 'react-router-dom';
import type { TaskRow } from '../api.ts';
import { recurrenceText } from '../../shared/tasks.ts';
import { shortDate } from '../format.ts';
import { Button } from './ui.tsx';

const PRIORITY_CLS = {
  high: 'bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-200',
  normal: '',
  low: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400',
} as const;

export function TaskList({
  tasks,
  timeZone,
  showContact = true,
  onComplete,
  onReopen,
  onDelete,
}: {
  tasks: Pick<
    TaskRow,
    | 'id'
    | 'title'
    | 'dueDate'
    | 'dueTime'
    | 'priority'
    | 'status'
    | 'recurrence'
    | 'contactId'
    | 'contactName'
  >[];
  timeZone: string;
  showContact?: boolean;
  onComplete: (id: string) => void;
  onReopen: (id: string) => void;
  onDelete?: (id: string) => void;
}) {
  return (
    <ul className="divide-y divide-gray-100 dark:divide-gray-800">
      {tasks.map((t) => {
        const done = t.status === 'done';
        const repeat = recurrenceText(t.recurrence);
        return (
          <li key={t.id} className="flex items-start gap-3 py-2">
            <input
              type="checkbox"
              className="mt-3 size-5 shrink-0 accent-accent-600"
              checked={done}
              aria-label={done ? `Reopen ${t.title}` : `Mark ${t.title} done`}
              onChange={() => (done ? onReopen(t.id) : onComplete(t.id))}
            />
            <div className="min-w-0 flex-1 py-2">
              <p className={`text-sm font-medium ${done ? 'text-gray-500 line-through' : ''}`}>
                {t.title}
                {t.priority !== 'normal' && !done && (
                  <span
                    className={`ml-2 rounded-full px-2 py-0.5 text-xs font-medium ${PRIORITY_CLS[t.priority]}`}
                  >
                    {t.priority === 'high' ? 'High' : 'Low'}
                  </span>
                )}
              </p>
              <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                {shortDate(t.dueDate, timeZone)}
                {t.dueTime ? ` at ${t.dueTime}` : ''}
                {repeat ? ` · ${repeat}` : ''}
                {showContact && t.contactId && t.contactName && (
                  <>
                    {' · '}
                    <Link to={`/contacts/${t.contactId}`} className="underline">
                      {t.contactName}
                    </Link>
                  </>
                )}
              </p>
            </div>
            {onDelete && (
              <Button
                variant="ghost"
                aria-label={`Delete ${t.title}`}
                onClick={() => onDelete(t.id)}
              >
                Delete
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
