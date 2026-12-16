import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildApp } from '../src/server/app.ts';
import { memoryRepos } from './helpers.ts';
import { pcpaoUrl, sunbizUrl, PCPAO_HOME, SUNBIZ_NAME_SEARCH } from '../src/shared/links.ts';

function setup() {
  const { db, repos, now } = memoryRepos();
  const backupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-c-'));
  const app = buildApp({ db, repos, dbPath: ':memory:', backupDir, clock: () => now });
  return { app, repos, now };
}

describe('contacts API', () => {
  it('creates with normalized phones and rejects bad input', async () => {
    const { app } = setup();
    const r = await app.inject({
      method: 'POST',
      url: '/api/contacts',
      payload: {
        type: 'expired',
        firstName: 'Jo',
        phones: [{ number: '(727) 555-0100' }],
        propertyAddress: '',
      },
    });
    expect(r.statusCode).toBe(201);
    const c = r.json().contact;
    expect(c.phones[0].number).toBe('7275550100');
    expect(c.propertyAddress).toBeNull(); // blank form field stored as unknown
    expect(c.stage).toBe('New');

    const bad = await app.inject({
      method: 'POST',
      url: '/api/contacts',
      payload: { type: 'expired', phones: [{ number: '555-0100' }] },
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error).toMatch(/10-digit/);

    const badStage = await app.inject({
      method: 'POST',
      url: '/api/contacts',
      payload: { type: 'buyer', stage: 'Prep' },
    });
    expect(badStage.statusCode).toBe(400);

    const unknownField = await app.inject({
      method: 'POST',
      url: '/api/contacts',
      payload: { type: 'buyer', hack: 1 },
    });
    expect(unknownField.statusCode).toBe(400);
  });

  it('patches fields, replaces phones only when given, and archives instead of deleting', async () => {
    const { app } = setup();
    const { contact } = (
      await app.inject({
        method: 'POST',
        url: '/api/contacts',
        payload: {
          type: 'expired',
          firstName: 'Al',
          phones: [{ number: '7275550100' }],
          emails: [{ address: 'a@example.com' }],
        },
      })
    ).json();
    const p1 = (
      await app.inject({
        method: 'PATCH',
        url: `/api/contacts/${contact.id}`,
        payload: { stage: 'Prep', opener: 'Hi' },
      })
    ).json();
    expect(p1.stage).toBe('Prep');
    expect(p1.opener).toBe('Hi');
    expect(p1.phones).toHaveLength(1);
    expect(p1.emails).toHaveLength(1);

    const p2 = (
      await app.inject({
        method: 'PATCH',
        url: `/api/contacts/${contact.id}`,
        payload: {
          phones: [{ number: '7275550101' }, { number: '7275550102', textConsent: true }],
        },
      })
    ).json();
    expect(p2.phones.map((p: { number: string }) => p.number)).toEqual([
      '7275550101',
      '7275550102',
    ]);
    expect(p2.phones[1].textConsent).toBe(true);
    expect(p2.emails).toHaveLength(1);

    await app.inject({
      method: 'PATCH',
      url: `/api/contacts/${contact.id}`,
      payload: { archived: true },
    });
    expect((await app.inject({ url: '/api/contacts' })).json()).toHaveLength(0);
    expect((await app.inject({ url: '/api/contacts?archived=1' })).json()).toHaveLength(1);

    const missing = await app.inject({ method: 'PATCH', url: '/api/contacts/nope', payload: {} });
    expect(missing.statusCode).toBe(404);
  });

  it('resets the stage when the type changes', async () => {
    const { app } = setup();
    const { contact } = (
      await app.inject({
        method: 'POST',
        url: '/api/contacts',
        payload: { type: 'expired', stage: 'Prep' },
      })
    ).json();
    const p = (
      await app.inject({
        method: 'PATCH',
        url: `/api/contacts/${contact.id}`,
        payload: { type: 'buyer' },
      })
    ).json();
    expect(p.stage).toBe('Lead');
  });

  it('searches by name, address, owner, MLS number, email and phone digits, with filters', async () => {
    const { app, repos } = setup();
    repos.contacts.create({
      type: 'expired',
      firstName: 'Avery',
      lastName: 'Stone',
      propertyAddress: '12 Palm Ln',
      mlsNumber: 'U8123456',
      ownerOfRecord: 'STONE FAMILY TRUST',
      phones: [{ number: '7275550100' }],
    });
    repos.contacts.create({
      type: 'buyer',
      firstName: 'Blake',
      lastName: 'River',
      emails: [{ address: 'blake@example.com' }],
      tags: ['hot'],
    });
    const names = async (qs: string) =>
      ((await app.inject({ url: `/api/contacts?${qs}` })).json() as { firstName: string }[]).map(
        (c) => c.firstName,
      );
    expect(await names('q=avery stone')).toEqual(['Avery']);
    expect(await names('q=palm')).toEqual(['Avery']);
    expect(await names('q=family trust')).toEqual(['Avery']);
    expect(await names('q=U8123')).toEqual(['Avery']);
    expect(await names('q=blake@')).toEqual(['Blake']);
    expect(await names('q=555-0100')).toEqual(['Avery']);
    expect(await names('q=%25')).toEqual([]); // literal % does not match everything
    expect(await names('type=buyer')).toEqual(['Blake']);
    expect(await names('stage=New')).toEqual(['Avery']);
    expect(await names('tag=hot')).toEqual(['Blake']);
    const row = (await app.inject({ url: '/api/contacts?q=avery' })).json()[0];
    expect(row.primaryPhone).toBe('7275550100');
  });

  it('quick add splits the name, logs the note, and flags duplicates by phone', async () => {
    const { app, repos } = setup();
    repos.contacts.create({
      type: 'sphere',
      firstName: 'Existing',
      phones: [{ number: '7275550100' }],
    });
    const r = await app.inject({
      method: 'POST',
      url: '/api/contacts/quick',
      payload: {
        name: 'Mary Ann Smith',
        phone: '727-555-0100',
        type: 'buyer',
        note: 'Met at open house',
      },
    });
    expect(r.statusCode).toBe(201);
    const { contact, duplicates } = r.json();
    expect(contact.firstName).toBe('Mary Ann');
    expect(contact.lastName).toBe('Smith');
    expect(duplicates).toEqual([expect.objectContaining({ reason: 'phone', name: 'Existing' })]);
    const detail = (await app.inject({ url: `/api/contacts/${contact.id}` })).json();
    expect(detail.activities).toEqual([
      expect.objectContaining({ kind: 'note', notes: 'Met at open house' }),
    ]);

    const bad = await app.inject({
      method: 'POST',
      url: '/api/contacts/quick',
      payload: { name: '', type: 'buyer' },
    });
    expect(bad.statusCode).toBe(400);
  });

  it('logs activity and updates last-contacted / letter-sent dates', async () => {
    const { app, repos, now } = setup();
    const c = repos.contacts.create({ type: 'expired' });
    const post = (payload: object) =>
      app.inject({ method: 'POST', url: '/api/activities', payload });
    expect((await post({ contactId: c.id, kind: 'note', notes: 'just a note' })).statusCode).toBe(
      201,
    );
    expect(repos.contacts.get(c.id)?.lastContactedAt).toBeNull();
    await post({ contactId: c.id, kind: 'letter_sent' });
    const after = repos.contacts.get(c.id);
    expect(after?.lastContactedAt).toBe(now.toISOString());
    expect(after?.letterSentAt).toBe(now.toISOString());
    expect((await post({ contactId: c.id, kind: 'bogus' })).statusCode).toBe(400);
    expect((await post({ contactId: 'missing', kind: 'note' })).statusCode).toBe(404);
    expect(repos.activities.listForContact(c.id)).toHaveLength(2);
  });

  it('detail includes related tasks, deals and duplicate warnings', async () => {
    const { app, repos } = setup();
    const a = repos.contacts.create({
      type: 'expired',
      propertyAddress: '12 Palm Lane',
      zip: '33770',
    });
    repos.contacts.create({ type: 'expired', propertyAddress: '12 palm ln', zip: '33770' });
    const d = (await app.inject({ url: `/api/contacts/${a.id}` })).json();
    expect(d.duplicates).toEqual([expect.objectContaining({ reason: 'address' })]);
    expect(d.tasks).toEqual([]);
    expect(d.deals).toEqual([]);
  });
});

describe('deep links', () => {
  it('builds a PCPAO address search, or falls back to the home page', () => {
    expect(pcpaoUrl({ propertyAddress: '315 Court St' })).toBe(
      'https://www.pcpao.gov/quick-search?qu=1&input=315%20Court%20St&search_option=address',
    );
    expect(pcpaoUrl({ propertyAddress: null })).toBe(PCPAO_HOME);
  });
  it('searches Sunbiz by entity name only for LLC owners', () => {
    expect(sunbizUrl({ isLLC: true, ownerOfRecord: 'PALM & BAY LLC' })).toContain(
      'searchTerm=PALM%20%26%20BAY%20LLC',
    );
    expect(sunbizUrl({ isLLC: false, ownerOfRecord: 'JOHN DOE' })).toBe(SUNBIZ_NAME_SEARCH);
  });
});
