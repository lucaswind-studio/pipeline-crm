// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { App } from '../src/client/App.tsx';
import { DEFAULT_SETTINGS } from '../src/shared/settings.ts';
import { memoryRepos } from './helpers.ts';
import { commitImport, previewImport } from '../src/server/services/importer.ts';

// Route the UI's fetches to the real import service on an in-memory database.
function wireToRealServer() {
  const { repos, now } = memoryRepos();
  repos.contacts.create({ type: 'expired', propertyAddress: '1 Existing Rd', firstName: 'Old' });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
      if (url === '/api/settings') return json(DEFAULT_SETTINGS);
      if (url === '/api/status')
        return json({
          lastBackupAt: now.toISOString(),
          lastCalendarExportAt: null,
          demoLoaded: false,
          contactCount: 1,
          dbPath: 'x',
        });
      if (url === '/api/intake/preview') return json(previewImport(repos, body, now));
      if (url === '/api/intake/commit') return json(commitImport(repos, body, now));
      return new Response('{}', { status: 404 });
    }),
  );
  return repos;
}

afterEach(() => vi.unstubAllGlobals());

it('imports a call-list sheet: detects the format, previews, and commits new rows and merges the existing one', async () => {
  const repos = wireToRealServer();
  render(
    <MemoryRouter initialEntries={['/intake']}>
      <App />
    </MemoryRouter>,
  );
  const csv = [
    'Address,Owner (skip trace),Phone 1,Phone 2,Email,Match,List price,DOM,Owner of record (county),More phones,More emails,Notes',
    '"12 Palm Ln, Largo",Ann Lee,(727) 555-0100,,ann@example.com,High,"$300,000",120,LEE ANN,727.555.0101; 7275550102,,',
    '1 Existing Rd,Old Owner,,,,,,,,,,',
  ].join('\n');
  const file = new File([csv], 'call list.csv', { type: 'text/csv' });
  await userEvent.upload(await screen.findByLabelText('CSV file'), file);

  expect(await screen.findByDisplayValue('Call list sheet')).toBeInTheDocument();
  expect(screen.getByText('2 rows found')).toBeInTheDocument();
  expect(screen.getByText(/All 1 need today's MLS status check/)).toBeInTheDocument();
  expect(screen.getByText('(727) 555-0102')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Old' })).toBeInTheDocument();

  // The existing contact has no skip-trace name, so the second row merges it in.
  expect(screen.getByText(/Adds filled skip-trace name/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Import 1 new, merge 1' }));
  expect(await screen.findByText('Import complete')).toBeInTheDocument();
  expect(repos.contacts.listAll().find((c) => c.firstName === 'Old')?.skipOwnerName).toBe(
    'Old Owner',
  );
  const ann = repos.contacts.listAll().find((c) => c.firstName === 'Ann');
  expect(ann?.phones).toHaveLength(3);
  expect(ann?.mlsStatusCheckedAt).toBeNull();
});
