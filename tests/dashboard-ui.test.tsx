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

afterEach(() => vi.unstubAllGlobals());

it('shows today’s dial progress and logs an open house into the scoreboard', async () => {
  const now = new Date();
  const { db, repos } = memoryRepos(now);
  const app = buildApp({
    db,
    repos,
    dbPath: ':memory:',
    backupDir: fs.mkdtempSync(path.join(os.tmpdir(), 'pdb-')),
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
  for (let i = 0; i < 3; i++) {
    repos.activities.add({
      contactId: null,
      timestamp: now.toISOString(),
      kind: 'dial',
      outcome: 'no_answer',
      notes: null,
    });
  }
  render(
    <MemoryRouter initialEntries={['/']}>
      <App />
    </MemoryRouter>,
  );
  expect(await screen.findByText('3 / 10 dials')).toBeInTheDocument();
  const openHouses = screen.getByText('Open houses').parentElement as HTMLElement;
  expect(within(openHouses).getByText('0 / 1')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '+ Log open house' }));
  expect(await within(openHouses).findByText('1 / 1')).toBeInTheDocument();
});
