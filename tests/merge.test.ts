import { mergeIntoExisting } from '../src/shared/merge.ts';
import { makeContact } from '../src/shared/contact.ts';
import { commitImport, previewImport } from '../src/server/services/importer.ts';
import { memoryRepos } from './helpers.ts';

const now = new Date('2026-12-16T15:00:00Z');

describe('mergeIntoExisting', () => {
  const existing = makeContact(
    {
      type: 'expired',
      firstName: 'Ann',
      stage: 'Attempting',
      propertyAddress: '12 Palm Ln',
      ownerOfRecord: 'LEE ANN',
      opener: 'My own opener',
      notes: 'Called twice',
      mlsStatus: 'Expired',
      statusDate: '2026-11-01',
      lastListPrice: 300000,
      mlsStatusCheckedAt: now.toISOString(),
      phones: [
        {
          number: '7275550100',
          dncChecked: true,
          dncCheckedAt: now.toISOString(),
          textConsent: true,
        },
      ],
      emails: [{ address: 'Ann@Example.com' }],
    },
    now,
  );

  it('adds only new phones/emails and keeps existing phone flags', () => {
    const { patch, changes } = mergeIntoExisting(existing, {
      type: 'expired',
      phones: [{ number: '7275550100' }, { number: '7275550199', source: 'skip_trace' }],
      emails: [{ address: 'ann@example.com' }, { address: 'new@example.com' }],
    });
    expect(patch.phones?.map((p) => p.number)).toEqual(['7275550100', '7275550199']);
    expect(patch.phones?.[0]).toMatchObject({ dncChecked: true, textConsent: true });
    expect(patch.emails?.map((e) => e.address)).toEqual(['Ann@Example.com', 'new@example.com']);
    expect(changes).toEqual(['1 new phone', '1 new email']);
  });

  it('fills blanks but never overwrites your edits, stage or name', () => {
    const { patch } = mergeIntoExisting(existing, {
      type: 'expired',
      firstName: 'Different',
      stage: 'Prep',
      opener: 'Imported opener',
      ownerOfRecord: 'SOMEONE ELSE',
      whyItFailed: 'Overpriced',
      llcOfficers: 'Pat (MGR)',
    });
    expect(patch).toEqual({ whyItFailed: 'Overpriced', llcOfficers: 'Pat (MGR)' });
  });

  it('replaces listing facts only when the status date is newer, and clears the MLS check', () => {
    const older = mergeIntoExisting(existing, {
      type: 'expired',
      statusDate: '2026-10-01',
      lastListPrice: 280000,
    });
    expect(older.patch.lastListPrice).toBeUndefined();
    const newer = mergeIntoExisting(existing, {
      type: 'expired',
      statusDate: '2026-12-10',
      mlsStatus: 'Canceled',
      lastListPrice: 289000,
    });
    expect(newer.patch).toMatchObject({
      statusDate: '2026-12-10',
      mlsStatus: 'Canceled',
      lastListPrice: 289000,
      mlsStatusCheckedAt: null,
    });
  });

  it('appends notes once, adds off-limits but never removes it, and only turns the LLC flag on', () => {
    const r = mergeIntoExisting(existing, {
      type: 'expired',
      notes: 'Owner moved',
      offLimitsReason: 'Family of listing agent',
      isLLC: true,
    });
    expect(r.patch.notes).toBe('Called twice\nOwner moved');
    expect(r.patch.offLimitsReason).toBe('Family of listing agent');
    expect(r.patch.isLLC).toBe(true);
    expect(
      mergeIntoExisting(
        { ...existing, notes: 'Called twice\nOwner moved' },
        { type: 'expired', notes: 'Owner moved' },
      ).changes,
    ).toEqual([]);
    const off = { ...existing, offLimitsReason: 'Listed by 1 Palm Realty', isLLC: true };
    expect(
      mergeIntoExisting(off, { type: 'expired', offLimitsReason: null, isLLC: false }).patch,
    ).toEqual({});
  });
});

describe('import with merging', () => {
  it('merges re-imported skip-trace phones into the existing contact and logs it', () => {
    const { repos } = memoryRepos(now);
    const c = repos.contacts.create({
      type: 'expired',
      propertyAddress: '12 Palm Ln',
      zip: '33770',
      stage: 'Attempting',
      phones: [{ number: '7275550100' }],
    });
    const csv =
      'address,zip,phone1,phone2,skipOwnerName\n12 Palm Lane,33770,7275550100,7275550101,Ann Lee\n12 Palm Ln,33770,7275550102,,';
    const p = previewImport(repos, { csv }, now);
    // Second row matches the same contact; only the first row merges into it.
    expect(p.counts).toEqual({ new: 0, merge: 1, duplicate: 1, error: 0 });
    const r = commitImport(repos, { csv, batchId: 'b2' }, now);
    expect(r.merged).toBe(1);
    const after = repos.contacts.get(c.id);
    expect(after?.phones.map((x) => x.number)).toEqual(['7275550100', '7275550101']);
    expect(after?.skipOwnerName).toBe('Ann Lee');
    expect(after?.stage).toBe('Attempting');
    expect(repos.activities.listForContact(c.id)[0]?.notes).toMatch(
      /Merged from import b2: 1 new phone; filled skip-trace name/,
    );
    // Running the file again picks up the second row's phone; a third run finds nothing new.
    expect(commitImport(repos, { csv }, now).merged).toBe(1);
    expect(previewImport(repos, { csv }, now).counts.merge).toBe(0);
  });

  it('can be turned off', () => {
    const { repos } = memoryRepos(now);
    repos.contacts.create({ type: 'expired', propertyAddress: '12 Palm Ln' });
    const p = previewImport(
      repos,
      { csv: 'address,phone1\n12 Palm Ln,7275550101', merge: false },
      now,
    );
    expect(p.counts).toEqual({ new: 0, merge: 0, duplicate: 1, error: 0 });
  });
});
