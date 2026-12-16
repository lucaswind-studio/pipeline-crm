// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { App } from '../src/client/App.tsx';
import { DEFAULT_SETTINGS } from '../src/shared/settings.ts';
import { makeContact } from '../src/shared/contact.ts';
import { prepChecklist, queueEligibility } from '../src/shared/compliance.ts';

const now = new Date('2026-12-16T15:00:00Z');

function mockServer(handlers: Record<string, (init?: RequestInit) => unknown>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      const key = `${init?.method ?? 'GET'} ${url.split('?')[0]}`;
      const base: Record<string, () => unknown> = {
        'GET /api/settings': () => DEFAULT_SETTINGS,
        'GET /api/status': () => ({
          lastBackupAt: now.toISOString(),
          lastCalendarExportAt: null,
          demoLoaded: false,
          contactCount: 1,
          dbPath: 'x',
        }),
      };
      const h = handlers[key] ?? base[key];
      if (!h) return new Response('{"error":"not mocked"}', { status: 404 });
      return new Response(JSON.stringify(h(init)), { status: 200 });
    }),
  );
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe('Quick Add', () => {
  it('opens with N from any screen, saves, and warns about a duplicate', async () => {
    const created = makeContact({ type: 'buyer', firstName: 'Mary', lastName: 'Smith' }, now);
    const calls = mockServer({
      'POST /api/contacts/quick': () => ({
        contact: created,
        duplicates: [{ contactId: 'x1', name: 'Existing Person', reason: 'phone' }],
      }),
    });
    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    );
    await screen.findByText(/1 contacts/);
    await userEvent.keyboard('n');
    const dialog = await screen.findByRole('dialog', { name: 'Quick add' });
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Mary Smith');
    await userEvent.type(within(dialog).getByLabelText('Phone'), '727-555-0100');
    await userEvent.click(within(dialog).getByText('Buyer'));
    await userEvent.type(within(dialog).getByLabelText('Note'), 'Open house lead');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add contact' }));

    expect(await screen.findByRole('dialog', { name: 'Contact added' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Existing Person' })).toHaveAttribute(
      'href',
      '/contacts/x1',
    );
    const post = calls.find((c) => c.url === '/api/contacts/quick');
    expect(JSON.parse(String(post?.init?.body))).toEqual({
      name: 'Mary Smith',
      phone: '727-555-0100',
      type: 'buyer',
      note: 'Open house lead',
    });

    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('does not open while typing in a field', async () => {
    mockServer({ 'GET /api/contacts': () => [] });
    render(
      <MemoryRouter initialEntries={['/contacts']}>
        <App />
      </MemoryRouter>,
    );
    const search = await screen.findByLabelText('Search contacts');
    await userEvent.type(search, 'nn');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('Contact detail', () => {
  it('shows tap-to-call links, DNC warnings, flags and deep links', async () => {
    const c = makeContact(
      {
        type: 'expired',
        firstName: 'Avery',
        lastName: 'Demo',
        propertyAddress: '12 Palm Ln',
        ownerMailingAddress: '9 Oak St, Akron OH',
        isLLC: true,
        ownerOfRecord: 'PALM LLC',
        phones: [
          { number: '7275550100' },
          { number: '7275550101', dncChecked: true, dncCheckedAt: now.toISOString() },
        ],
      },
      now,
    );
    const [first] = c.phones;
    if (!first) throw new Error('fixture');
    c.phones.push({ ...first, id: 'p3', number: '7275550102', internalDnc: true });
    mockServer({
      [`GET /api/contacts/${c.id}`]: () => ({
        contact: c,
        activities: [],
        tasks: [],
        deals: [],
        duplicates: [],
        prep: prepChecklist(c, { now, timeZone: 'America/New_York' }),
        eligibility: queueEligibility(c, { now, timeZone: 'America/New_York' }),
      }),
    });
    render(
      <MemoryRouter initialEntries={[`/contacts/${c.id}`]}>
        <App />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('heading', { name: 'Avery Demo' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '(727) 555-0100' })).toHaveAttribute(
      'href',
      'tel:7275550100',
    );
    expect(screen.getAllByText('DNC not checked')).toHaveLength(1);
    expect(screen.getByText(/^DNC checked Dec/)).toBeInTheDocument();
    // Gate: not verified today, LLC officers missing -> badges with fixes; prep checklist shown.
    expect(screen.getByText('Not in the call queue:')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /MLS not verified today/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /LLC officers missing/ })).toBeInTheDocument();
    expect(screen.getByText('1. MLS status verified today')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Mark skip traced/ })).toBeDisabled();
    // Internal do-not-call numbers are not dialable.
    expect(screen.queryByRole('link', { name: '(727) 555-0102' })).not.toBeInTheDocument();
    expect(screen.getByText('Do not call (internal)')).toBeInTheDocument();
    expect(screen.getByText('Absentee owner')).toBeInTheDocument();
    expect(screen.getByText('LLC owner')).toBeInTheDocument();
    const pcpao = screen.getByRole('link', { name: /PCPAO: this address/ });
    expect(pcpao).toHaveAttribute('target', '_blank');
    expect(pcpao).toHaveAttribute('rel', 'noopener noreferrer');
    expect(pcpao.getAttribute('href')).toContain('input=12%20Palm%20Ln');
    expect(screen.getByRole('link', { name: /Sunbiz: this LLC/ }).getAttribute('href')).toContain(
      'searchTerm=PALM%20LLC',
    );
  });
});
