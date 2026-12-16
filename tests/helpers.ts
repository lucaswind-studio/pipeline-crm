import { openDb } from '../src/server/db/connection.ts';
import { createSqliteRepositories } from '../src/server/repos/sqlite.ts';

export function memoryRepos(now = new Date('2026-12-16T15:00:00Z')) {
  const db = openDb(':memory:');
  const repos = createSqliteRepositories(db, () => now);
  return { db, repos, now };
}
