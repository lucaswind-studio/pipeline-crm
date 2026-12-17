import { useEffect, useState } from 'react';
import { NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { QuickAdd } from './components/QuickAdd.tsx';
import { ContactsScreen } from './screens/Contacts.tsx';
import { ContactDetailScreen } from './screens/ContactDetail.tsx';
import { IntakeScreen } from './screens/Intake.tsx';
import { VerifyTodayScreen } from './screens/VerifyToday.tsx';
import { AppProvider, useApp } from './AppContext.tsx';
import { Banner } from './components/ui.tsx';
import { DashboardScreen } from './screens/Dashboard.tsx';
import { SettingsScreen } from './screens/Settings.tsx';
import { CallQueueScreen } from './screens/CallQueue.tsx';
import { TasksScreen } from './screens/Tasks.tsx';
import { DealsScreen } from './screens/Deals.tsx';
import { BoardScreen } from './screens/Board.tsx';
import { Placeholder } from './screens/Placeholder.tsx';

const NAV = [
  { to: '/', label: 'Dashboard', end: true },
  { to: '/queue', label: 'Call Queue' },
  { to: '/board', label: 'Pipeline board' },
  { to: '/verify', label: 'Verify today' },
  { to: '/intake', label: 'Intake' },
  { to: '/contacts', label: 'Contacts' },
  { to: '/tasks', label: 'Tasks' },
  { to: '/deals', label: 'Deals & Income' },
  { to: '/settings', label: 'Settings' },
];

export function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}

function Shell() {
  const { settings, setTheme, error, refresh, bumpData } = useApp();
  const dark = settings?.theme === 'dark';
  const [quickAdd, setQuickAdd] = useState(false);
  // The pipeline board needs the full width for its six lines.
  const wide = useLocation().pathname === '/board';

  // "n" opens Quick Add from any screen, unless you're typing in a field.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'n' || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return;
      e.preventDefault();
      setQuickAdd(true);
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:m-2 focus:rounded focus:bg-white focus:p-2"
      >
        Skip to content
      </a>
      <nav
        aria-label="Main"
        className="border-b border-gray-200 bg-white md:sticky md:top-0 md:h-screen md:w-56 md:shrink-0 md:border-r md:border-b-0 dark:border-gray-800 dark:bg-gray-900"
      >
        <div className="flex items-center justify-between gap-3 px-5 py-4">
          <span className="text-lg font-semibold tracking-tight">
            Pipeline<span className="text-accent-600">.</span>
          </span>
          <button
            type="button"
            onClick={() => setQuickAdd(true)}
            title="Quick add (N)"
            className="inline-flex min-h-9 items-center rounded-lg px-3 text-sm font-medium text-accent-700 ring-1 ring-accent-600 hover:bg-accent-50 dark:text-accent-500 dark:hover:bg-gray-800"
          >
            + Add
          </button>
        </div>
        <ul className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col md:overflow-visible">
          {NAV.map((n) => (
            <li key={n.to}>
              <NavLink
                to={n.to}
                end={n.end ?? false}
                className={({ isActive }) =>
                  `flex min-h-11 items-center rounded-lg px-3 text-sm font-medium whitespace-nowrap ${
                    isActive
                      ? 'bg-accent-50 text-accent-700 dark:bg-gray-800 dark:text-accent-500'
                      : 'text-gray-600 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800'
                  }`
                }
              >
                {n.label}
              </NavLink>
            </li>
          ))}
        </ul>
        <div className="hidden px-3 md:absolute md:bottom-4 md:block md:w-full">
          <button
            type="button"
            onClick={() => void setTheme(dark ? 'light' : 'dark')}
            aria-pressed={dark}
            className="flex min-h-11 w-full items-center rounded-lg px-3 text-sm text-gray-600 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800"
          >
            {dark ? 'Light mode' : 'Dark mode'}
          </button>
        </div>
      </nav>
      <main
        id="main"
        className={`mx-auto w-full min-w-0 flex-1 px-5 py-8 md:px-10 ${wide ? 'max-w-[96rem]' : 'max-w-5xl'}`}
      >
        {error && (
          <div className="mb-6">
            <Banner tone="error">
              Can't reach the Pipeline server ({error}). Is the start window still open?
            </Banner>
          </div>
        )}
        <Routes>
          <Route path="/" element={<DashboardScreen />} />
          <Route path="/queue" element={<CallQueueScreen />} />
          <Route path="/board" element={<BoardScreen />} />
          <Route path="/intake" element={<IntakeScreen />} />
          <Route path="/verify" element={<VerifyTodayScreen />} />
          <Route path="/contacts" element={<ContactsScreen />} />
          <Route path="/contacts/:id" element={<ContactDetailScreen />} />
          <Route path="/tasks" element={<TasksScreen />} />
          <Route path="/deals" element={<DealsScreen />} />
          <Route path="/settings" element={<SettingsScreen />} />
          <Route path="*" element={<Placeholder title="Not found" />} />
        </Routes>
      </main>
      {quickAdd && (
        <QuickAdd
          onClose={() => setQuickAdd(false)}
          onSaved={() => {
            bumpData();
            void refresh();
          }}
        />
      )}
    </div>
  );
}
