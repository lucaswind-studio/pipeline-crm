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

const NOW = new Date('2026-12-16T15:00:00Z');

function wire() {
  const { db, repos, now } = memoryRepos(NOW);
  const app = buildApp({
    db,
    repos,
    dbPath: ':memory:',
    backupDir: fs.mkdtempSync(path.join(os.tmpdir(), 'pqu-')),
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
  const base = {
    type: 'expired' as const,
    stage: 'Prep' as const,
    ownerOfRecord: 'Owner',
    mlsStatus: 'Expired' as const,
    mlsStatusCheckedAt: NOW.toISOString(),
  };
  const a = repos.contacts.create({
    ...base,
    firstName: 'Avery',
    lastName: 'Stone',
    statusDate: '2026-12-15',
    opener: 'Saw your home came off the market',
    phones: [{ number: '7275550100' }],
  });
  const b = repos.contacts.create({
    ...base,
    firstName: 'Blake',
    lastName: 'Reed',
    statusDate: '2026-12-10',
    phones: [{ number: '7275550200' }],
  });
  return { repos, a, b };
}

function open() {
  render(
    <MemoryRouter initialEntries={['/queue']}>
      <App />
    </MemoryRouter>,
  );
}

afterEach(() => vi.unstubAllGlobals());

it('shows one card at a time with the opener and a tel: link, and logs by keyboard', async () => {
  const { repos, a } = wire();
  open();
  expect(await screen.findByRole('heading', { name: 'Avery Stone' })).toBeInTheDocument();
  expect(screen.getByText('1 of 2')).toBeInTheDocument();
  expect(screen.getByText('Saw your home came off the market')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Call \(727\) 555-0100/ })).toHaveAttribute(
    'href',
    'tel:7275550100',
  );
  expect(screen.getByText(/isn't marked as checked against the Do Not Call/)).toBeInTheDocument();

  await userEvent.keyboard('2'); // Voicemail
  expect(await screen.findByRole('heading', { name: 'Blake Reed' })).toBeInTheDocument();
  expect(screen.getByText('Logged: Voicemail')).toBeInTheDocument();
  expect(screen.getByText('1 of 1')).toBeInTheDocument();
  const after = repos.contacts.get(a.id);
  expect(after?.attemptCount).toBe(1);
  expect(after?.stage).toBe('Attempting');
});

it('number keys are ignored while typing a note', async () => {
  const { repos, a } = wire();
  open();
  await screen.findByRole('heading', { name: 'Avery Stone' });
  await userEvent.type(screen.getByLabelText(/Note/), 'call after 5');
  expect(screen.getByRole('heading', { name: 'Avery Stone' })).toBeInTheDocument();
  expect(repos.contacts.get(a.id)?.attemptCount).toBe(0);
});

it('call back later needs a time; appointment set celebrates', async () => {
  const { repos, a, b } = wire();
  open();
  await screen.findByRole('heading', { name: 'Avery Stone' });
  await userEvent.click(screen.getByRole('button', { name: /Call back later/ }));
  const log = screen.getByRole('button', { name: 'Log Call back later' });
  expect(log).toBeDisabled();
  await userEvent.type(screen.getByLabelText('Call back at'), '2026-12-18T17:30');
  await userEvent.click(log);
  expect(await screen.findByRole('heading', { name: 'Blake Reed' })).toBeInTheDocument();
  expect(repos.contacts.get(a.id)?.nextFollowUpAt).toBe(new Date('2026-12-18T17:30').toISOString());

  await userEvent.click(screen.getByRole('button', { name: /Appointment set/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Log Appointment set' }));
  expect(await screen.findByText('Appointment set. Nice work.')).toBeInTheDocument();
  expect(repos.contacts.get(b.id)?.stage).toBe('Listing Appointment Set');
  expect(screen.getByText('Queue done for this session.')).toBeInTheDocument();
});

it('do not call asks to confirm, then blocks the numbers', async () => {
  const { repos, a } = wire();
  open();
  await screen.findByRole('heading', { name: 'Avery Stone' });
  await userEvent.keyboard('9');
  expect(repos.contacts.get(a.id)?.attemptCount).toBe(0);
  await userEvent.click(screen.getByRole('button', { name: 'Yes, do not call' }));
  await screen.findByRole('heading', { name: 'Blake Reed' });
  expect(repos.internalDnc.listAll().map((e) => e.number)).toContain('7275550100');
  expect(repos.contacts.get(a.id)?.stage).toBe('Do Not Contact');
});

it('empty queue points to Verify today', async () => {
  wire();
  open();
  await screen.findByRole('heading', { name: 'Avery Stone' });
  await userEvent.click(screen.getByRole('button', { name: 'Skip for now' }));
  await userEvent.click(screen.getByRole('button', { name: 'Skip for now' }));
  expect(screen.getByText('Queue done for this session.')).toBeInTheDocument();
  expect(
    within(screen.getByRole('main')).getByRole('link', { name: 'Verify today' }),
  ).toHaveAttribute('href', '/verify');
});
