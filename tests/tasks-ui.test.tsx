// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { App } from '../src/client/App.tsx';
import { buildApp } from '../src/server/app.ts';
import { memoryRepos } from './helpers.ts';
import { localDateOf } from '../src/shared/time.ts';

function wire() {
  const { db, repos, now } = memoryRepos(new Date());
  const app = buildApp({
    db,
    repos,
    dbPath: ':memory:',
    backupDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ptu-')),
    clock: () => now,
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const r = await app.inject({
        method: (init?.method ?? 'GET') as 'GET',
        url,
        payload: init?.body ? JSON.parse(String(init.body)) : undefined,
      });
      return new Response(r.statusCode === 204 ? null : r.body, { status: r.statusCode });
    }),
  );
  return repos;
}

afterEach(() => vi.unstubAllGlobals());

it('adds a recurring task for today, completes it, and the next one appears in Upcoming', async () => {
  const repos = wire();
  render(
    <MemoryRouter initialEntries={['/tasks']}>
      <App />
    </MemoryRouter>,
  );
  expect(await screen.findByText('Nothing due today.')).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText('Task'), 'Text sphere');
  await userEvent.selectOptions(screen.getByLabelText('Repeats'), 'daily');
  await userEvent.click(screen.getByRole('button', { name: 'Add task' }));
  expect(await screen.findByText('Text sphere')).toBeInTheDocument();
  expect(screen.getByText(/Every day/)).toBeInTheDocument();

  await userEvent.click(screen.getByLabelText('Mark Text sphere done'));
  expect(await screen.findByText('Nothing due today.')).toBeInTheDocument();
  const tabs = screen.getByRole('tablist', { name: 'Task lists' });
  await userEvent.click(within(tabs).getByRole('tab', { name: /Upcoming/ }));
  expect(screen.getByText('Text sphere')).toBeInTheDocument();

  const all = repos.tasks.listAll();
  expect(all.map((t) => t.status).sort()).toEqual(['done', 'open']);
  const today = localDateOf(new Date(), 'America/New_York');
  expect((all.find((t) => t.status === 'open')?.dueDate ?? '') > today).toBe(true);
});
