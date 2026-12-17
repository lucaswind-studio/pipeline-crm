// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react';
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
    backupDir: fs.mkdtempSync(path.join(os.tmpdir(), 'pbu-')),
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

it('shows the five lines and moves a card with the Move menu and by dragging', async () => {
  const repos = wire();
  const c = repos.contacts.create({
    type: 'expired',
    firstName: 'Ann',
    lastName: 'Lee',
    propertyAddress: '123 Main St',
    stage: 'In Conversation',
  });
  const nora = repos.contacts.create({ type: 'expired', firstName: 'Nora', stage: 'New' });
  render(
    <MemoryRouter initialEntries={['/board']}>
      <App />
    </MemoryRouter>,
  );
  const conversation = await screen.findByRole('region', { name: /^Conversation/ });
  expect(await within(conversation).findByText('123 Main St')).toBeInTheDocument();
  for (const name of [/^Contacted/, /^Appointment/, /^On Market/, /^Sold/]) {
    expect(screen.getByRole('region', { name })).toBeInTheDocument();
  }
  // Nora hasn't been contacted; mailing her a letter moves her card to Contacted.
  const notContacted = screen.getByRole('region', { name: /^Not contacted/ });
  await userEvent.click(within(notContacted).getByRole('button', { name: 'Mailed letter: Nora' }));
  const contacted = screen.getByRole('region', { name: /^Contacted/ });
  expect(await within(contacted).findByText('Nora')).toBeInTheDocument();
  expect(await screen.findByText('Letter logged.')).toBeInTheDocument();
  expect(repos.activities.listForContact(nora.id).map((a) => a.kind)).toEqual(['letter_sent']);

  await userEvent.selectOptions(screen.getByLabelText('Move 123 Main St to'), 'on_market');
  const onMarket = screen.getByRole('region', { name: /^On Market/ });
  expect(await within(onMarket).findByText('123 Main St')).toBeInTheDocument();
  expect(await screen.findByText('On the market. Nice work.')).toBeInTheDocument();
  await vi.waitFor(() => expect(repos.contacts.get(c.id)?.stage).toBe('On Market'));

  // Drag to Sold.
  const data = new Map<string, string>();
  const dataTransfer = {
    setData: (k: string, v: string) => data.set(k, v),
    getData: (k: string) => data.get(k) ?? '',
    dropEffect: 'move',
    effectAllowed: 'move',
  };
  const card = within(onMarket).getByText('123 Main St').closest('li') as HTMLElement;
  const sold = screen.getByRole('region', { name: /^Sold/ });
  fireEvent.dragStart(card, { dataTransfer });
  fireEvent.dragOver(sold, { dataTransfer });
  fireEvent.drop(sold, { dataTransfer });
  expect(await within(sold).findByText('123 Main St')).toBeInTheDocument();
  await vi.waitFor(() => expect(repos.contacts.get(c.id)?.stage).toBe('Sold'));
});
