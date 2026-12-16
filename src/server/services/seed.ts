import type { Repositories } from '../repos/types.ts';
import type { ActivityKind, MlsStatus, Outcome } from '../../shared/types.ts';
import { addDays, localDateOf } from '../../shared/time.ts';
import { newId } from '../../shared/id.ts';

/**
 * Demo data: obviously fake people ("Demo" surname prefix, 555-01xx numbers, "Sample" streets).
 * Every row is linked to an isDemo contact so "Clear demo data" removes all of it.
 */
export function loadDemoData(repos: Repositories, now: Date): { contacts: number } {
  if (repos.contacts.hasDemo()) return { contacts: 0 };
  const tz = repos.settings.get().timezone;
  const today = localDateOf(now, tz);
  let n = 0;
  const phone = () => `727555${String(100 + n++).padStart(4, '0')}`;
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();

  const first = [
    'Avery',
    'Blake',
    'Casey',
    'Devon',
    'Emery',
    'Finley',
    'Gray',
    'Harper',
    'Indy',
    'Jules',
    'Kai',
    'Lane',
  ];
  const streets = [
    'Sample Palm Ln',
    'Example Bay Dr',
    'Placeholder Ave N',
    'Fictional Ct',
    'Testing Way',
    'Mock Harbor Blvd',
  ];
  const cities: [string, string][] = [
    ['St. Petersburg', '33701'],
    ['Clearwater', '33755'],
    ['Largo', '33770'],
    ['Dunedin', '33698'],
    ['Seminole', '33772'],
    ['Pinellas Park', '33781'],
  ];
  const statuses: MlsStatus[] = ['Expired', 'Expired', 'Canceled', 'Expired', 'Active', 'Canceled'];

  return repos.transaction(() => {
    const ids: string[] = [];
    first.forEach((f, i) => {
      const [city, zip] = cities[i % cities.length] as [string, string];
      const street = `${1000 + i * 37} ${streets[i % streets.length]}`;
      const isLLC = i === 3;
      const price = 225_000 + i * 31_000;
      const c = repos.contacts.create({
        type: 'expired',
        isDemo: true,
        firstName: f,
        lastName: `Demo-${String.fromCharCode(65 + i)}`,
        phones: [
          {
            number: phone(),
            label: 'Mobile',
            source: 'skip_trace',
            dncChecked: i % 3 === 0,
            dncCheckedAt: i % 3 === 0 ? daysAgo(1) : null,
          },
          ...(i % 2 === 0
            ? [{ number: phone(), label: 'Landline', source: 'skip_trace' as const }]
            : []),
        ],
        emails: [{ address: `${f.toLowerCase()}.demo@example.com` }],
        propertyAddress: street,
        city,
        zip,
        mlsNumber: `U8${String(100000 + i * 913).slice(0, 6)}`,
        mlsStatus: statuses[i % statuses.length] ?? 'Expired',
        statusDate: addDays(today, -(i + 1)),
        lastListPrice: price,
        dom: 90 + i * 11,
        priceDropCount: i % 4,
        listingAgent: 'Sample Agent',
        listingOffice: 'Example Realty (demo)',
        ownerOfRecord: isLLC ? 'SAMPLE HOLDINGS LLC' : `${f.toUpperCase()} DEMO`,
        ownerMailingAddress:
          i % 3 === 1 ? '55 Elsewhere Rd, Demo Town OH 44000' : `${street}, ${city} FL ${zip}`,
        isLLC,
        llcOfficers: isLLC ? 'Pat Sample (MGR)' : null,
        homestead: i % 3 !== 1,
        floodOrEvacZone: ['A', 'B', 'Non-evac', 'C'][i % 4] ?? null,
        skipOwnerName: `${f} Demo`,
        skipMatch: (['High', 'Medium', 'High', 'Low'] as const)[i % 4] ?? 'High',
        skipType: 'name',
        skipTracedAt: daysAgo(2),
        plannedCallBy: addDays(today, 1),
        trueValueLow: price - 30_000,
        trueValueHigh: price - 5_000,
        verdict: 'Overpriced for condition (demo)',
        whyItFailed: 'Listed about 8% above the sold comps and photos were dark (demo text).',
        valueAddAngle: 'Price to the comps and re-shoot photos in daylight (demo text).',
        opener: 'I noticed the price dropped twice but the photos never changed (demo text).',
        source: 'Matrix Expired',
        batchId: 'demo-batch',
        stage: i < 4 ? 'New' : i < 9 ? 'Attempting' : 'In Conversation',
        attemptCount: i < 4 ? 0 : (i % 5) + 1,
        lastContactedAt: i < 4 ? null : daysAgo(i % 5),
        offLimitsReason: i === 11 ? 'Listed by 1 Palm Realty' : null,
      });
      ids.push(c.id);
    });

    const buyers = ['Morgan', 'Noel', 'Oakley', 'Parker'];
    buyers.forEach((f, i) => {
      const c = repos.contacts.create({
        type: 'buyer',
        isDemo: true,
        firstName: f,
        lastName: 'Demo-Buyer',
        phones: [{ number: phone(), label: 'Mobile', textConsent: true }],
        emails: [{ address: `${f.toLowerCase()}.buyer@example.com` }],
        source: i % 2 ? 'Open House' : 'Referral',
        stage: (['Lead', 'In Conversation', 'Showing', 'Agreement Signed'] as const)[i] ?? 'Lead',
        agreementSigned: i === 3,
        agreementSignedAt: i === 3 ? daysAgo(5) : null,
        budgetMin: 250_000 + i * 50_000,
        budgetMax: 350_000 + i * 50_000,
        areas: 'Clearwater, Dunedin',
        timeline: '60-90 days',
      });
      ids.push(c.id);
    });

    const sphere = ['Quinn', 'Reese', 'Sage', 'Tatum', 'Umi', 'Vale'];
    sphere.forEach((f, i) => {
      const c = repos.contacts.create({
        type: 'sphere',
        isDemo: true,
        firstName: f,
        lastName: 'Demo-Sphere',
        phones: [{ number: phone(), label: 'Mobile' }],
        source: 'Sphere',
        relationship:
          ['Former coworker', 'Neighbor', 'Gym', 'Church', 'College friend', 'Cousin'][i] ?? null,
        desiredTouchCadenceDays: 30 + (i % 3) * 30,
        lastContactedAt: daysAgo(20 + i * 15),
      });
      ids.push(c.id);
    });

    // Three weeks of activity on the expireds so later dashboards have something to show.
    // Only on the ones already attempted: the first four are fresh and have never been dialed.
    const expiredIds = ids.slice(4, 11);
    const outcomes: [ActivityKind, Outcome | null][] = [
      ['dial', 'no_answer'],
      ['dial', 'voicemail'],
      ['dial', 'no_answer'],
      ['dial', 'conversation'],
      ['dial', 'wrong_number'],
      ['dial', 'not_interested'],
      ['dial', 'call_back_later'],
    ];
    let k = 0;
    for (let d = 20; d >= 1; d--) {
      const date = addDays(today, -d);
      const dow = new Date(`${date}T12:00:00Z`).getUTCDay();
      if (dow === 0 || dow === 6) continue;
      for (let j = 0; j < 12; j++) {
        const [kind, outcome] = outcomes[k % outcomes.length] as [ActivityKind, Outcome | null];
        repos.activities.add({
          contactId: expiredIds[k % expiredIds.length] ?? null,
          timestamp: new Date(
            `${date}T${String(14 + (j % 6)).padStart(2, '0')}:00:00Z`,
          ).toISOString(),
          kind,
          outcome,
          notes: null,
        });
        k++;
      }
    }
    repos.activities.add({
      contactId: ids[10] ?? null,
      timestamp: daysAgo(3),
      kind: 'appointment_set',
      outcome: 'appointment_set',
      notes: 'Demo appointment',
    });

    repos.tasks.add({
      id: newId(),
      title: 'Call back about pricing (demo)',
      dueDate: today,
      dueTime: '10:30',
      priority: 'high',
      status: 'open',
      contactId: ids[9] ?? null,
      recurrence: null,
      completedAt: null,
      createdAt: now.toISOString(),
    });
    repos.tasks.add({
      id: newId(),
      title: 'Send comps to buyer (demo)',
      dueDate: addDays(today, 2),
      dueTime: null,
      priority: 'normal',
      status: 'open',
      contactId: ids[13] ?? null,
      recurrence: null,
      completedAt: null,
      createdAt: now.toISOString(),
    });

    repos.deals.add({
      id: newId(),
      contactId: ids[15] ?? null,
      side: 'buyer',
      salePrice: 410_000,
      commissionPct: 2.5,
      splitPct: 50,
      status: 'pending',
      closedDate: null,
      createdAt: now.toISOString(),
    });
    repos.deals.add({
      id: newId(),
      contactId: ids[14] ?? null,
      side: 'buyer',
      salePrice: 340_000,
      commissionPct: 2.5,
      splitPct: 50,
      status: 'closed',
      closedDate: addDays(today, -10),
      createdAt: now.toISOString(),
    });

    repos.skipLedger.add({
      id: newId(),
      contactId: ids[0] ?? null,
      date: addDays(today, -2),
      searchType: 'name',
      note: 'demo',
    });

    return { contacts: ids.length };
  });
}
