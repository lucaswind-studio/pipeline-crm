import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  detectPreset,
  mappingFor,
  parseCsv,
  parseDate,
  parseMlsStatus,
  parseMoney,
  rowToContact,
  templateCsv,
  PIPELINE_COLUMNS,
} from '../src/shared/csvImport.ts';
import { commitImport, previewImport } from '../src/server/services/importer.ts';
import { buildApp } from '../src/server/app.ts';
import { memoryRepos } from './helpers.ts';

const opts = { batchId: 'b1', defaultSource: 'Matrix Expired' as const };

describe('parseCsv', () => {
  it('strips a BOM and keeps quoted commas and newlines', () => {
    const text = '﻿address,notes\r\n"12 Palm Ln, Unit 4","Line one\nline two, with comma"\r\n,\r\n';
    const { headers, rows } = parseCsv(text);
    expect(headers).toEqual(['address', 'notes']);
    expect(rows).toEqual([
      { address: '12 Palm Ln, Unit 4', notes: 'Line one\nline two, with comma' },
    ]);
  });
  it('renames duplicate and blank headers instead of dropping columns', () => {
    expect(parseCsv('Phone,Phone,\n1,2,3').headers).toEqual(['Phone', 'Phone (2)', 'Column 3']);
  });
});

describe('value parsers', () => {
  it.each([
    ['$375,000', 375000],
    ['375000', 375000],
    ['375k', 375000],
    ['', null],
    ['n/a', null],
  ])('money %s', (v, out) => expect(parseMoney(v)).toBe(out));
  it.each([
    ['2026-12-01', '2026-12-01'],
    ['12/1/2026', '2026-12-01'],
    ['12/01/26', '2026-12-01'],
    ['2/30/2026', null],
    ['soon', null],
  ])('date %s', (v, out) => expect(parseDate(v)).toBe(out));
  it('normalizes MLS statuses', () => {
    expect(parseMlsStatus('EXPIRED')).toBe('Expired');
    expect(parseMlsStatus('Cancelled')).toBe('Canceled');
    expect(parseMlsStatus('Temp Off Market')).toBe('Temporarily Off-Market');
    expect(parseMlsStatus('weird')).toBe('Unknown');
    expect(parseMlsStatus('')).toBeNull();
  });
});

describe('presets', () => {
  const callListHeaders = [
    'Address',
    'Owner (skip trace)',
    'Phone 1',
    'Phone 2',
    'Email',
    'Match',
    'List price',
    'DOM',
    'Owner of record (county)',
    'More phones',
    'More emails',
    'Notes',
  ];
  it('detects the call-list sheet and the Pipeline batch format', () => {
    expect(detectPreset(callListHeaders)).toBe('callList');
    expect(detectPreset([...PIPELINE_COLUMNS])).toBe('pipeline');
    expect(detectPreset(['Street', 'Seller', 'Cell'])).toBe('custom');
  });
  it('maps the call-list sheet, splitting More phones on ;', () => {
    const m = mappingFor('callList', callListHeaders);
    const r = rowToContact(
      {
        Address: '45 Bay Ave',
        'Owner (skip trace)': 'Mary Ann Smith',
        'Phone 1': '(727) 555-0100',
        'Phone 2': '727.555.0101',
        Email: 'Mary@Example.com',
        Match: 'high',
        'List price': '$410,000',
        DOM: '133',
        'Owner of record (county)': 'SMITH MARY ANN',
        'More phones': '+1 727 555 0102; 7275550100; 555-12',
        'More emails': 'm2@example.com; bad@',
        Notes: 'Call after 5',
      },
      m,
      opts,
    );
    const c = r.input;
    expect(c?.phones?.map((p) => p.number)).toEqual(['7275550100', '7275550101', '7275550102']);
    expect(c?.emails?.map((e) => e.address)).toEqual(['mary@example.com', 'm2@example.com']);
    expect(c?.firstName).toBe('Mary Ann');
    expect(c?.lastName).toBe('Smith');
    expect(c?.skipMatch).toBe('High');
    expect(c?.lastListPrice).toBe(410000);
    expect(c?.ownerOfRecord).toBe('SMITH MARY ANN');
    expect(r.warnings).toEqual(
      expect.arrayContaining([expect.stringMatching(/555-12/), expect.stringMatching(/bad@/)]),
    );
  });
});

describe('rowToContact rules', () => {
  const m = mappingFor('pipeline', [...PIPELINE_COLUMNS]);
  it('requires an address or a name', () => {
    expect(rowToContact({ city: 'Largo' }, m, opts).errors).toEqual(['Needs an address or a name']);
    expect(rowToContact({ ownerOfRecord: 'DOE JOHN' }, m, opts).input).not.toBeNull();
  });
  it('never imports an MLS check date, sets Prep stage, batch and off-limits', () => {
    const c = rowToContact(
      { address: '1 A St', offLimitsReason: 'Listed by 1 Palm Realty', mlsStatus: 'Expired' },
      m,
      opts,
    ).input;
    expect(c?.mlsStatusCheckedAt).toBeNull();
    expect(c?.stage).toBe('Prep');
    expect(c?.batchId).toBe('b1');
    expect(c?.offLimitsReason).toBe('Listed by 1 Palm Realty');
    expect(c?.source).toBe('Matrix Expired');
  });
  it('flags LLC owners from the name when isLLC is blank, but not trusts', () => {
    expect(
      rowToContact({ address: '1 A St', ownerOfRecord: 'PALM BAY HOLDINGS LLC' }, m, opts).input
        ?.isLLC,
    ).toBe(true);
    expect(
      rowToContact({ address: '1 A St', ownerOfRecord: 'SUNCOAST INC.' }, m, opts).input?.isLLC,
    ).toBe(true);
    expect(
      rowToContact({ address: '1 A St', ownerOfRecord: 'DOE FAMILY TRUST' }, m, opts).input?.isLLC,
    ).toBe(false);
    expect(
      rowToContact({ address: '1 A St', ownerOfRecord: 'X LLC', isLLC: 'no' }, m, opts).input
        ?.isLLC,
    ).toBe(false);
  });
  it('warns about unparseable numbers and dates instead of failing the row', () => {
    const r = rowToContact({ address: '1 A St', dom: 'lots', statusDate: 'yesterday' }, m, opts);
    expect(r.input?.dom).toBeNull();
    expect(r.warnings).toHaveLength(2);
  });
  it('template has exactly the Pipeline batch headers', () => {
    expect(parseCsv(templateCsv()).headers).toEqual([...PIPELINE_COLUMNS]);
    expect(parseCsv(templateCsv()).rows).toHaveLength(0);
  });
});

describe('import preview and commit', () => {
  const csv = [
    'address,zip,skipOwnerName,phone1,email1,ownerOfRecord,isLLC,offLimitsReason',
    '12 Palm Lane,33770,Ann Lee,7275550100,ann@example.com,LEE ANN,,',
    '12 PALM LN.,33770,Ann Lee,,,,,', // same address as line 2 -> in-file duplicate
    '9 Oak St,33771,Bo Chu,727-555-0100,,,,', // same phone as line 2
    '5 Sea Ct,33772,Cy Dee,7275550200,,SEA LLC,yes,',
    ',,,,,,,', // blank row is skipped by the parser
    ',33773,,,,,,', // no address and no name -> error
    '7 Gull Way,33774,Di Eve,7275550300,,EVE DI,,Listed by 1 Palm Realty',
    '1 Existing Rd,33775,Ed Fox,,,,,', // matches a contact already in the database
  ].join('\n');

  it('previews counts, duplicates and the needs-prep summary', () => {
    const { repos, now } = memoryRepos();
    repos.contacts.create({
      type: 'expired',
      propertyAddress: '1 Existing Road',
      zip: '33775',
      firstName: 'Old',
    });
    const p = previewImport(repos, { csv }, now);
    expect(p.preset).toBe('pipeline');
    expect(p.total).toBe(7);
    expect(p.counts).toEqual({ new: 3, merge: 1, duplicate: 2, error: 1 });
    expect(p.rows.find((r) => r.line === 3)?.duplicateOf?.name).toBe('the row on line 2');
    expect(p.rows.find((r) => r.line === 4)?.duplicateOf?.reason).toBe('phone');
    const existingRow = p.rows.find((r) => r.address.startsWith('1 Existing'));
    expect(existingRow?.duplicateOf?.name).toBe('Old');
    expect(existingRow?.status).toBe('merge');
    expect(existingRow?.mergeChanges).toEqual(['filled skip-trace name']);
    expect(p.needsPrep).toEqual({
      mlsCheck: 3,
      noOwner: 0,
      llcNoOfficers: 1,
      noPhone: 0,
      offLimits: 1,
    });
    expect(p.batchId).toBe('batch-2026-12-16-1000');
  });

  it('commits only new rows, keeps off-limits, and re-importing adds nothing', () => {
    const { repos, now } = memoryRepos();
    const r = commitImport(repos, { csv, batchId: 'dec16', merge: false }, now);
    expect(r).toEqual({
      batchId: 'dec16',
      imported: 4,
      merged: 0,
      skippedDuplicates: 2,
      errors: 1,
    });
    const all = repos.contacts.listAll();
    expect(
      all.every(
        (c) => c.batchId === 'dec16' && c.mlsStatusCheckedAt === null && c.stage === 'Prep',
      ),
    ).toBe(true);
    expect(all.find((c) => c.propertyAddress === '7 Gull Way')?.offLimitsReason).toBe(
      'Listed by 1 Palm Realty',
    );
    expect(commitImport(repos, { csv }, now).imported).toBe(0);
  });

  it('keeps internal do-not-call numbers blocked after a re-import', () => {
    const { repos, now } = memoryRepos();
    repos.internalDnc.add('7275550200', 'asked not to be called');
    commitImport(repos, { csv }, now);
    const sea = repos.contacts.listAll().find((c) => c.propertyAddress === '5 Sea Ct');
    expect(sea?.phones[0]?.internalDnc).toBe(true);
  });

  it('accepts a custom mapping and rejects columns the file does not have', () => {
    const { repos, now } = memoryRepos();
    const text = 'Street,Seller,Cell\n3 Reef Rd,Gil Ho,7275550400';
    const p = previewImport(
      repos,
      {
        csv: text,
        preset: 'custom',
        mapping: { address: 'Street', skipOwnerName: 'Seller', phone1: 'Cell' },
      },
      now,
    );
    expect(p.counts.new).toBe(1);
    expect(p.rows[0]?.phones).toEqual(['7275550400']);
    expect(() => previewImport(repos, { csv: text, mapping: { address: 'Nope' } }, now)).toThrow(
      /no column "Nope"/,
    );
  });

  it('serves the template and handles bad requests over HTTP', async () => {
    const { db, repos, now } = memoryRepos();
    const app = buildApp({
      db,
      repos,
      dbPath: ':memory:',
      backupDir: fs.mkdtempSync(path.join(os.tmpdir(), 'pi-')),
      clock: () => now,
    });
    const t = await app.inject({ url: '/api/intake/template.csv' });
    expect(t.headers['content-disposition']).toMatch(/pipeline-batch-template\.csv/);
    expect(t.body.startsWith('address,city,zip')).toBe(true);
    const empty = await app.inject({
      method: 'POST',
      url: '/api/intake/preview',
      payload: { csv: '' },
    });
    expect(empty.statusCode).toBe(400);
    const ok = await app.inject({ method: 'POST', url: '/api/intake/commit', payload: { csv } });
    expect(ok.json().imported).toBe(4);
  });
});

describe('address duplicates when a ZIP is missing on one side', () => {
  it('matches on street when the file has no ZIP, and when the database has none', () => {
    const { repos, now } = memoryRepos();
    repos.contacts.create({
      type: 'expired',
      propertyAddress: '1407 Mock Harbor Blvd',
      zip: '33781',
      firstName: 'A',
    });
    repos.contacts.create({ type: 'expired', propertyAddress: '22 Gull Way', firstName: 'B' });
    const csv =
      'address,zip\n1407 Mock Harbor Boulevard,\n22 Gull Way,33770\n22 Gull Way N,33770\n1407 Mock Harbor Blvd,33999';
    const p = previewImport(repos, { csv }, now);
    // The second row also brings a ZIP the existing contact lacks, so it merges.
    expect(p.rows.map((r) => r.status)).toEqual(['duplicate', 'merge', 'new', 'new']);
  });
});

describe('one-cell addresses', () => {
  const m = mappingFor('callList', ['Address']);
  it.each([
    ['12 Palm Ln, Largo', '12 Palm Ln', 'Largo', null],
    ['12 Palm Ln, Largo FL 33770', '12 Palm Ln', 'Largo', '33770'],
    [
      '1450 Sample Bay Dr, St. Petersburg, FL 33701-1234',
      '1450 Sample Bay Dr',
      'St. Petersburg',
      '33701',
    ],
    ['12 Palm Ln Unit 4', '12 Palm Ln Unit 4', null, null],
  ])('%s', (cell, street, city, zip) => {
    const c = rowToContact({ Address: cell }, m, opts).input;
    expect([c?.propertyAddress, c?.city, c?.zip]).toEqual([street, city, zip]);
  });
});
