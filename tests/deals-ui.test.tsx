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

function wire() {
  const { db, repos, now } = memoryRepos(new Date());
  const app = buildApp({
    db,
    repos,
    dbPath: ':memory:',
    backupDir: fs.mkdtempSync(path.join(os.tmpdir(), 'pdu-')),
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

it('adds a pending deal with the math shown, then marks it closed and income updates', async () => {
  wire();
  render(
    <MemoryRouter initialEntries={['/deals']}>
      <App />
    </MemoryRouter>,
  );
  expect(await screen.findByText(/No deals yet/)).toBeInTheDocument();
  const form = screen.getByRole('form', { name: 'New deal' });
  await userEvent.type(within(form).getByLabelText('Sale price'), '375000');
  expect(within(form).getByText('$375,000 × 2.5% × 50% = $4,687.50')).toBeInTheDocument();
  await userEvent.click(within(form).getByRole('button', { name: 'Add deal' }));

  const list = await screen.findByRole('region', { name: 'Deals' });
  expect(await within(list).findByText('Pending')).toBeInTheDocument();
  expect(screen.getByText('Pending (not counted)').parentElement).toHaveTextContent('$4,688');

  await userEvent.click(within(list).getByRole('button', { name: 'Mark closed…' }));
  await userEvent.click(within(list).getByRole('button', { name: 'Mark closed' }));
  expect(await screen.findByText('Closed. Nice work.')).toBeInTheDocument();
  expect(within(list).getByText('Closed')).toBeInTheDocument();
  expect(screen.getByText(/closed take-home$/).parentElement).toHaveTextContent('$4,688');
});
