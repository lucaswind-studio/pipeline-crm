import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../AppContext.tsx';
import { Banner, Card, PageHeader } from '../components/ui.tsx';
import { relativeTime } from '../format.ts';

const STALE_BACKUP_MS = 36 * 60 * 60 * 1000;

export function DashboardScreen() {
  const { status, settings } = useApp();
  const [now] = useState(() => Date.now());
  const tz = settings?.timezone ?? 'America/New_York';
  const lastBackup = status?.lastBackupAt ?? null;
  const backupStale =
    status !== null && (!lastBackup || now - Date.parse(lastBackup) > STALE_BACKUP_MS);

  return (
    <>
      <PageHeader title="Dashboard">
        <Link
          to="/queue"
          className="inline-flex min-h-11 items-center rounded-lg bg-accent-600 px-5 text-sm font-medium text-white hover:bg-accent-700"
        >
          Start calling
        </Link>
      </PageHeader>
      <div className="space-y-6">
        {backupStale && (
          <Banner tone="warn">
            No backup in the last day and a half.{' '}
            <Link className="underline" to="/settings#data">
              Back up now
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
        <Card title="Today">
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Streak, income bar, weekly scoreboard and funnel arrive in phase 8.
          </p>
        </Card>
        <p className="text-xs text-gray-500 dark:text-gray-400">
          {status ? `${status.contactCount.toLocaleString()} contacts · ` : ''}Last backed up{' '}
          {relativeTime(lastBackup, tz)}
        </p>
      </div>
    </>
  );
}
