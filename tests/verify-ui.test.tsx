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

// Route the UI's fetches to the real Fastify app on an in-memory database.
function wire() {
  const { db, repos, now } = memoryRepos(new Date('2026-12-16T15:00:00Z'));
  const app = buildApp({
    db,
    repos,
    dbPath: ':memory:',
    backupDir: fs.mkdtempSync(path.join(os.tmpdir(), 'pv-')),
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
      return new Response(r.body, { status: r.statusCode });
    }),
  );
  return repos;
}

afterEach(() => vi.unstubAllGlobals());

it('Verify today: bulk-marks selected contacts and they leave the list', async () => {
  const repos = wire();
  const a = repos.contacts.create({
    type: 'expired',
    stage: 'Prep',
    firstName: 'Avery',
    ownerOfRecord: 'A',
    phones: [{ number: '7275550100' }],
  });
  repos.contacts.create({ type: 'expired', stage: 'Prep', firstName: 'Blake' });
  render(
    <MemoryRouter initialEntries={['/verify']}>
      <App />
    </MemoryRouter>,
  );
  expect(await screen.findByText("2 need today's check")).toBeInTheDocument();
  expect(screen.getByText('Also: No owner of record')).toBeInTheDocument();
  await userEvent.click(screen.getByLabelText('Select Avery'));
  const bar = screen.getByText('1 selected').closest('div') as HTMLElement;
  await userEvent.click(within(bar).getByRole('button', { name: 'Still Expired' }));
  expect(await screen.findByText('Verified 1 as Expired for today.')).toBeInTheDocument();
  expect(screen.getByText("1 need today's check")).toBeInTheDocument();
  expect(repos.contacts.get(a.id)?.mlsStatus).toBe('Expired');
});

it('Contact screen: one tap on "Still Expired" makes a prepped contact ready for the queue', async () => {
  const repos = wire();
  const c = repos.contacts.create({
    type: 'expired',
    stage: 'Prep',
    firstName: 'Casey',
    ownerOfRecord: 'C',
    mlsStatus: 'Expired',
    phones: [{ number: '7275550100' }],
  });
  render(
    <MemoryRouter initialEntries={[`/contacts/${c.id}`]}>
      <App />
    </MemoryRouter>,
  );
  expect(await screen.findByRole('button', { name: /MLS not verified today/ })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Still Expired' }));
  expect(await screen.findByText('Ready for the call queue.')).toBeInTheDocument();
});

it('Re-listed owner: marking Active blocks and offers a 6-month follow-up', async () => {
  const repos = wire();
  const c = repos.contacts.create({
    type: 'expired',
    stage: 'Attempting',
    firstName: 'Dana',
    ownerOfRecord: 'D',
    phones: [{ number: '7275550100' }],
  });
  render(
    <MemoryRouter initialEntries={[`/contacts/${c.id}`]}>
      <App />
    </MemoryRouter>,
  );
  await userEvent.selectOptions(await screen.findByLabelText('Status changed to'), 'Active');
  await userEvent.click(await screen.findByRole('button', { name: 'Follow up on 2027-06-16' }));
  expect(
    await screen.findByRole('button', { name: /Active: Represented — do not solicit/ }),
  ).toBeInTheDocument();
  expect(repos.contacts.get(c.id)?.stage).toBe('Long-Term Follow-Up');
  expect(repos.contacts.get(c.id)?.nextFollowUpAt?.slice(0, 10)).toBe('2027-06-16');
});
