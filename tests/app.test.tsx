// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { App } from '../src/client/App.tsx';
import { DEFAULT_SETTINGS } from '../src/shared/settings.ts';

function mockServer() {
  let settings = structuredClone(DEFAULT_SETTINGS);
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
    if (url === '/api/settings' && init?.method === 'PUT') {
      settings = { ...settings, ...(JSON.parse(String(init.body)) as object) };
      return json(settings);
    }
    if (url === '/api/settings') return json(settings);
    if (url === '/api/status')
      return json({
        lastBackupAt: null,
        lastCalendarExportAt: null,
        demoLoaded: true,
        contactCount: 22,
        dbPath: 'x',
      });
    return new Response('{}', { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe('app shell', () => {
  it('shows the dashboard with backup and demo banners', async () => {
    mockServer();
    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    );
    expect(await screen.findByText(/22 contacts/)).toBeInTheDocument();
    expect(screen.getByText(/No backup in the last day and a half/)).toBeInTheDocument();
    expect(screen.getByText(/Demo data is loaded/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Start calling' })).toHaveAttribute('href', '/queue');
  });

  it('shows take-home math on Settings and saves edits', async () => {
    const fetchMock = mockServer();
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <App />
      </MemoryRouter>,
    );
    expect(await screen.findByText('$4,688')).toBeInTheDocument();
    const dial = screen.getByLabelText(/Daily dial minimum/);
    await userEvent.clear(dial);
    await userEvent.type(dial, '12');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
    const put = fetchMock.mock.calls.find(([, i]) => i?.method === 'PUT');
    expect(JSON.parse(String(put?.[1]?.body)).dailyDialMinimum).toBe(12);
  });
});
