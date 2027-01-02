// Work with only an Abrechnungsgrundlage in the billing review's actions and
// reads over the in-memory database: a field worker reads and saves nothing,
// and another organization's job is refused before its basis is read or a
// step saved. A Festpreis job's review lists its newest version's Festpreis
// with what every version's parts handed on, and its time prefilled as „Im
// Festpreis enthalten“; a job „nach Aufwand“ prices time and material at its
// newest version's frozen rates, not today's. A Festpreis part reaches the
// save as one Pauschale at its amount, named by the newest version's id, never
// a replaced version's; „Alles Offene abrechnen“ bills what remains of it and
// excludes the time; the reader for invoice drafts passes a part on with its
// version's id and no cost.
// supabase/tests/billing_charging_basis.sql proves the function's checks.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
import { assertRefused } from './operations-boundary-refusals';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { z } from '@/lib/zod';

const festpreisJob = '95700000-0000-4000-8000-000000000201';
const aufwandJob = '95700000-0000-4000-8000-000000000202';
const foreignJob = '95700000-0000-4000-8000-000000000209';
/** A job whose project's order supersedes its own Festpreis. */
const supersededJob = '95700000-0000-4000-8000-000000000203';
/** A job „nach Aufwand“ on which nobody has worked yet. */
const untouchedJob = '95700000-0000-4000-8000-000000000204';
/** A Festpreis job of which no step billed anything yet, and on which nobody has worked. */
const freshJob = '95700000-0000-4000-8000-000000000205';
const lena = '95700000-0000-4000-8000-000000000301';
const monteurstunde = '95700000-0000-4000-8000-000000000401';
const festpreisV1 = '95700000-0000-4000-8000-000000000501';
const festpreisV2 = '95700000-0000-4000-8000-000000000502';
const freshFestpreis = '95700000-0000-4000-8000-000000000506';
const aufwandV1 = '95700000-0000-4000-8000-000000000503';
const pipeLine = '95700000-0000-4000-8000-000000000601';
const pipeItem = '95700000-0000-4000-8000-000000000602';
const stepId = '95700000-0000-4000-8000-000000000701';

const job = (id: string, organization: string, number: string) => ({
  id,
  organization_id: organization,
  project_id: null,
  job_number: number,
  title: 'Spülkasten',
  job_project: null,
  client: null,
});
const world = installActionWorld({
  jobs: [
    job(festpreisJob, ORGANIZATION_A, 'AUF-1'),
    job(aufwandJob, ORGANIZATION_A, 'AUF-2'),
    job(supersededJob, ORGANIZATION_A, 'AUF-3'),
    job(untouchedJob, ORGANIZATION_A, 'AUF-4'),
    job(freshJob, ORGANIZATION_A, 'AUF-5'),
    job(foreignJob, ORGANIZATION_B, 'AUF-9'),
  ],
  projects: [],
  billing_steps: [],
  time_segments: [],
  time_timeline_revisions: [{ organization_id: ORGANIZATION_A, revision: 3 }],
  leistungen: [
    {
      id: monteurstunde,
      organization_id: ORGANIZATION_A,
      leistung_number: 'L-1',
      kind: 'arbeit',
      unit: 'hour',
      archived_at: null,
    },
  ],
  profiles: [{ id: lena, first_name: 'Lena', last_name: 'Monteurin', email: 'lena@example.test' }],
  // 10 m pipe used on the job „nach Aufwand“.
  job_material_lines: [
    {
      id: pipeLine,
      organization_id: ORGANIZATION_A,
      job_id: aufwandJob,
      project_id: null,
      item_id: pipeItem,
      status: 'planned',
      planned_quantity: 10,
      taken_quantity: 10,
      used_quantity: 10,
      returned_quantity: 0,
      is_unplanned: false,
      created_at: '2026-12-01T08:00:00+00:00',
    },
  ],
  inventory_items: [
    { id: pipeItem, organization_id: ORGANIZATION_A, name: 'Kupferrohr 15 mm', unit: 'meter' },
  ],
  job_material_use_events: [
    {
      id: '95700000-0000-4000-8000-000000000603',
      organization_id: ORGANIZATION_A,
      job_id: aufwandJob,
      project_id: null,
      job_material_line_id: pipeLine,
      item_id: pipeItem,
      unit: 'meter',
      quantity: 10,
      cost_amount_cents: 800,
      cost_price_quantity: 1,
      corrects_event_id: null,
      note: null,
      actor_id: CALLER_ID,
      created_at: '2026-12-01T09:00:00+00:00',
    },
  ],
});

// Lena's approved 2 h on whichever job the review reads, but the two on which nobody has worked.
function approved(
  id: string,
  jobId: string,
  entryType: 'clock_in' | 'clock_out',
  timestamp: string,
): TimeEntry {
  return {
    id,
    userId: lena,
    organizationId: ORGANIZATION_A,
    entryType,
    timestamp,
    isManual: false,
    jobId,
    status: 'approved',
    reviewedBy: null,
    reviewedAt: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}
let ended = true;
mock.module('@/lib/time-tracking/entry-read-actions', () => ({
  getTimeEntriesForJob: async (jobId: string) => ({
    success: true,
    entries: [
      approved('95700000-0000-4000-8000-000000000801', jobId, 'clock_in', '2026-11-30T07:00:00.000Z'),
      approved('95700000-0000-4000-8000-000000000802', jobId, 'clock_out', '2026-11-30T09:00:00.000Z'),
    ].slice(0, jobId === untouchedJob || jobId === freshJob ? 0 : ended ? 2 : 1),
    participants: [],
  }),
  getTimeEntriesForProjectJobs: async () => ({ success: true, jobs: [] }),
}));

const { saveBillingStep, saveRemainingBillingStep } = await import('@/lib/orders/billing-actions');
const { readBillingReview, readReviewedPositions } = await import('@/lib/orders/billing-reads');

const version = (id: string, number: number, basis: Record<string, unknown>) => ({
  id,
  version: number,
  reason: number > 1 ? 'Preis neu vereinbart' : null,
  fixedPriceCents: null,
  fixedPriceText: null,
  pricing: null,
  ...basis,
  skontoTiers: [],
  orderedByName: 'Erika Musterfrau',
  orderedOn: '2026-11-20',
  orderChannel: 'telefon',
  note: '',
  recordedAt: '2026-11-20T08:00:00+00:00',
  recordedBy: null,
});
// The Festpreis job: version 1 at 400 €, replaced by version 2 at 480 €; the job „nach Aufwand“
// froze the Monteurstunde at 61 € and 10 % off material, while it costs 68 € today.
const versions: Record<string, unknown[]> = {
  [festpreisJob]: [
    version(festpreisV2, 2, {
      kind: 'festpreis',
      fixedPriceCents: 48000,
      fixedPriceText: 'Spülkasten tauschen',
    }),
    version(festpreisV1, 1, {
      kind: 'festpreis',
      fixedPriceCents: 40000,
      fixedPriceText: 'Spülkasten tauschen',
    }),
  ],
  [supersededJob]: [
    version(festpreisV2, 1, {
      kind: 'festpreis',
      fixedPriceCents: 48000,
      fixedPriceText: 'Spülkasten tauschen',
    }),
  ],
  [freshJob]: [
    version(freshFestpreis, 1, {
      kind: 'festpreis',
      fixedPriceCents: 48000,
      fixedPriceText: 'Spülkasten tauschen',
    }),
  ],
  [untouchedJob]: [
    version('95700000-0000-4000-8000-000000000505', 1, {
      kind: 'nach_aufwand',
      pricing: { condition: null, materialDiscountTenths: 0, rates: [] },
    }),
  ],
  [aufwandJob]: [
    version(aufwandV1, 1, {
      kind: 'nach_aufwand',
      pricing: {
        condition: { id: '95700000-0000-4000-8000-000000000504', version: 1, validFrom: '2026-01-01' },
        materialDiscountTenths: 100,
        rates: [
          {
            leistungId: monteurstunde,
            kind: 'arbeit',
            number: 'L-1',
            name: 'Monteurstunde',
            unit: 'hour',
            unitLabel: 'Std',
            taxRateBasisPoints: 1900,
            priceVersionId: null,
            listPriceCents: 6100,
            priceCents: 6100,
            source: 'listenpreis',
          },
        ],
      },
    }),
  ],
};

// Step 1 billed 150 € of version 1's Festpreis.
const festpreisSteps = [
  {
    id: stepId,
    number: 1,
    correctsStepId: null,
    createdAt: '2026-11-25T08:00:00+00:00',
    createdBy: null,
    positions: [
      {
        id: '95700000-0000-4000-8000-000000000702',
        sourceKind: 'festpreis',
        sourceId: festpreisV1,
        name: 'Spülkasten tauschen',
        quantity: '1.000',
        unit: 'flat_rate',
        unitLabel: 'psch',
        decision: 'billable',
        exclusionReason: null,
        unitPriceCents: 15000,
        priceQuantity: 1,
        taxRateBasisPoints: 1900,
        amountCents: 15000,
        costAmountCents: null,
        costPriceQuantity: null,
      },
    ],
  },
];
const reviewOf = (work: string) => ({
  // The superseded job's project holds an order.
  projectOrdered: work === supersededJob,
  orders: [],
  changes: [],
  material:
    work === aufwandJob
      ? [{ lineId: pipeLine, fromOrder: false, articleBillable: true, billable: '0', excluded: '0' }]
      : [],
  timeJobs: [{ id: work, number: 'AUF-1', title: 'Spülkasten' }],
  time: [],
  steps: work === festpreisJob ? festpreisSteps : [],
});

world.rpc = ({ name, args }) => {
  const own = args.p_organization_id === ORGANIZATION_A;
  if (name === 'get_billing_review')
    return { data: own ? reviewOf(String(args.p_work_id)) : null, error: null };
  if (name === 'get_work_charging_bases')
    return { data: own ? (versions[String(args.p_work_id)] ?? []) : [], error: null };
  if (name === 'leistung_prices_on_day')
    return {
      data: [
        {
          leistung_id: monteurstunde,
          unit: 'hour',
          tax_rate_basis_points: 1900,
          price_version_id: '95700000-0000-4000-8000-000000000402',
          valid_from: '2026-01-01',
          sale_price_cents: 6800,
          cost_rate_cents: 4200,
        },
      ],
      error: null,
    };
  if (name === 'read_inventory_item_prices_on_day')
    return {
      data: [
        {
          item_id: pipeItem,
          unit: 'meter',
          tax_rate_basis_points: 1900,
          purchase_amount_cents: null,
          purchase_price_quantity: null,
          purchase_valid_from: null,
          purchase_source: null,
          sale_amount_cents: 1500,
          sale_price_quantity: 1,
          sale_valid_from: '2026-01-01',
          sale_source: 'manual',
        },
      ],
      error: null,
    };
  if (name === 'save_billing_step') return { data: { stepId, number: 2, replay: false }, error: null };
  return { data: null, error: { code: 'P0001', message: `unexpected_function_${name}` } };
};

const work = (targetId: string) => ({ targetType: 'job' as const, targetId });
/** A part of 120 € as the page saves it, which reviewed version 2 unless `reviewed` names another. */
const part = (targetId: string, sourceId = festpreisV2, quantity = '1', reviewed = 2) =>
  saveBillingStep({
    work: work(targetId),
    expectedSteps: 1,
    expectedBasisVersion: reviewed,
    attemptKey: '96700000-0000-4000-8000-000000000101',
    correction: null,
    positions: [
      {
        sourceKind: 'festpreis',
        sourceId,
        quantity,
        decision: 'billable',
        reason: null,
        unitPriceCents: 12000,
        priceQuantity: 1,
      },
    ],
  });
const remaining = (targetId: string) =>
  saveRemainingBillingStep({ work: work(targetId), attemptKey: '96700000-0000-4000-8000-000000000102' });
const savedPositions = () =>
  z
    .array(z.record(z.string(), z.unknown()))
    .parse(world.rpcCalls.find((call) => call.name === 'save_billing_step')?.args.p_positions);

// A field worker saves and reads nothing of the work; nothing reaches the database.
signInAs(world, 'employee');
await assertRefused(
  world,
  [
    ['saveBillingStep', () => part(festpreisJob)],
    ['saveRemainingBillingStep', () => remaining(festpreisJob)],
    ['readBillingReview', () => readBillingReview(work(festpreisJob))],
    ['readReviewedPositions', () => readReviewedPositions(work(festpreisJob))],
  ],
  { success: false, error: 'not_authorized' },
  'none',
);

for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  // Another organization's job is refused before its basis is read or a step saved.
  for (const [name, call] of [
    ['readBillingReview', () => readBillingReview(work(foreignJob))],
    ['saveBillingStep', () => part(foreignJob)],
    ['saveRemainingBillingStep', () => remaining(foreignJob)],
  ] as const) {
    world.rpcCalls.length = 0;
    assert.deepEqual(await call(), { success: false, error: 'work_not_found' }, `${role}: ${name}`);
    assert.deepEqual(
      world.rpcCalls.filter((call) => call.name !== 'get_billing_review').map((call) => call.name),
      [],
      `${role}: ${name} read the foreign basis or saved`,
    );
  }

  // The Festpreis job: version 2's 480 €, of which version 1's part of 150 € is handed on; Lena's
  // 2 h at the list price, prefilled as included.
  const festpreis = await readBillingReview(work(festpreisJob));
  assert.ok(festpreis.success);
  assert.deepEqual(festpreis.review.chargingBasis, { kind: 'festpreis', version: 2 });
  assert.deepEqual(festpreis.review.festpreis, {
    id: festpreisV2,
    version: 2,
    name: 'Spülkasten tauschen',
    fixedPriceCents: 48000,
    handedOn: { billable: 15000, excluded: 0 },
    taxRateBasisPoints: 1900,
    unitLabel: 'psch',
  });
  assert.deepEqual(
    festpreis.review.time.map(({ kind, available, price, includedIn }) => ({
      kind,
      available,
      price,
      includedIn,
    })),
    [
      {
        kind: 'time',
        available: 2000,
        price: { unitPriceCents: 6800, priceQuantity: 1, taxRateBasisPoints: 1900 },
        includedIn: 'festpreis',
      },
    ],
  );

  // The job „nach Aufwand“: the frozen 61 € and 10 % off the pipe's 15 €, not today's 68 € and 15 €.
  const aufwand = await readBillingReview(work(aufwandJob));
  assert.ok(aufwand.success);
  assert.deepEqual(aufwand.review.chargingBasis, { kind: 'nach_aufwand', version: 1 });
  assert.equal(aufwand.review.festpreis, null);
  assert.deepEqual(
    [...aufwand.review.time, ...aufwand.review.material].map(
      ({ kind, price, cost, rateLeistungId, includedIn }) => ({
        kind,
        price: price?.unitPriceCents,
        cost: cost?.amountCents,
        rateLeistungId,
        includedIn,
      }),
    ),
    [
      { kind: 'time', price: 6100, cost: 4200, rateLeistungId: monteurstunde, includedIn: null },
      { kind: 'material', price: 1350, cost: 800, rateLeistungId: null, includedIn: null },
    ],
  );

  // Before any work the review still names the basis, so its page says that nothing is to bill yet.
  const untouched = await readBillingReview(work(untouchedJob));
  assert.ok(untouched.success);
  assert.deepEqual(
    [untouched.review.chargingBasis, untouched.review.time, untouched.review.material],
    [{ kind: 'nach_aufwand', version: 1 }, [], []],
  );

  // Before the first step a Festpreis is open in full, also without any work: the review offers all of it.
  const fresh = await readBillingReview(work(freshJob));
  assert.ok(fresh.success);
  assert.deepEqual([fresh.review.steps, fresh.review.time, fresh.review.material], [[], [], []]);
  assert.deepEqual(fresh.review.chargingBasis, { kind: 'festpreis', version: 1 });
  assert.deepEqual(fresh.review.festpreis, {
    id: freshFestpreis,
    version: 1,
    name: 'Spülkasten tauschen',
    fixedPriceCents: 48000,
    handedOn: { billable: 0, excluded: 0 },
    taxRateBasisPoints: 1900,
    unitLabel: 'psch',
  });

  // A job whose project holds an order is covered by the project's Auftragsumfang: its own Festpreis
  // is neither read nor billable, as on its page.
  world.rpcCalls.length = 0;
  const superseded = await readBillingReview(work(supersededJob));
  assert.ok(superseded.success);
  assert.deepEqual(
    [superseded.review.chargingBasis, superseded.review.festpreis, superseded.review.time],
    [null, null, []],
  );
  assert.ok(!world.rpcCalls.some((call) => call.name === 'get_work_charging_bases'));
  assert.deepEqual(await part(supersededJob), { success: false, error: 'source_not_found' });
  assert.ok(
    !world.rpcCalls.some((call) => call.name === 'save_billing_step'),
    `${role}: a superseded part was saved`,
  );

  // A part of 120 €: one Pauschale at its amount, named by version 2, as the caller of the own organization.
  world.rpcCalls.length = 0;
  assert.deepEqual(await part(festpreisJob), { success: true, stepId, number: 2 });
  const save = world.rpcCalls.find((call) => call.name === 'save_billing_step');
  assert.equal(save?.args.p_organization_id, ORGANIZATION_A);
  assert.equal(save?.args.p_actor_id, CALLER_ID);
  assert.deepEqual(savedPositions(), [
    {
      sourceKind: 'festpreis',
      sourceId: festpreisV2,
      quantity: '1',
      decision: 'billable',
      reason: null,
      unitPriceCents: 12000,
      priceQuantity: 1,
      taxRateBasisPoints: 1900,
      amountCents: 12000,
      unitLabel: 'psch',
      basisVersion: 2,
    },
  ]);

  // A page that reviewed version 1 sends version 1, never the version the action read now, so the
  // database refuses the step under its lock (basis_changed in supabase/tests/billing_charging_basis.sql).
  world.rpcCalls.length = 0;
  await part(festpreisJob, festpreisV2, '1', 1);
  assert.deepEqual(
    savedPositions().map((position) => position.basisVersion),
    [1],
  );

  // A part of the replaced version, or a fraction of a Pauschale, never reaches the save.
  for (const [label, call] of [
    ['a replaced version', () => part(festpreisJob, festpreisV1)],
    ['half a Pauschale', () => part(festpreisJob, festpreisV2, '0.5')],
    ['a Festpreis on work „nach Aufwand“', () => part(aufwandJob, aufwandV1)],
  ] as const) {
    world.rpcCalls.length = 0;
    assert.deepEqual(await call(), { success: false, error: 'source_not_found' }, `${role}: ${label}`);
    assert.ok(
      !world.rpcCalls.some((call) => call.name === 'save_billing_step'),
      `${role}: ${label} was saved`,
    );
  }

  // „Alles Offene abrechnen“: the 330 € that remain billable, Lena's time excluded as included, at the
  // time revision the action read.
  world.rpcCalls.length = 0;
  assert.deepEqual(await remaining(festpreisJob), { success: true, stepId, number: 2, omittedTime: null });
  assert.equal(world.rpcCalls.find((call) => call.name === 'save_billing_step')?.args.p_time_revision, 3);
  // „Alles Offene abrechnen“ reviews and saves in one press: every position names the version it read.
  assert.deepEqual(
    savedPositions().map((position) => position.basisVersion),
    [2, 2],
  );
  assert.deepEqual(
    savedPositions().map(({ sourceKind, quantity, decision, reason, unitPriceCents, amountCents }) => ({
      sourceKind,
      quantity,
      decision,
      reason,
      unitPriceCents,
      amountCents,
    })),
    [
      {
        sourceKind: 'festpreis',
        quantity: '1',
        decision: 'billable',
        reason: null,
        unitPriceCents: 33000,
        amountCents: 33000,
      },
      {
        sourceKind: 'time',
        quantity: '2',
        decision: 'excluded',
        reason: 'Im Festpreis enthalten',
        unitPriceCents: 6800,
        amountCents: 13600,
      },
    ],
  );

  // The reader for invoice drafts passes the part on with its version's id and no cost.
  const positions = await readReviewedPositions(work(festpreisJob));
  assert.ok(positions.success);
  assert.deepEqual(
    positions.positions.map((position) => [
      position.sourceKind,
      position.sourceId,
      position.unit,
      position.amountCents,
      ['detail', 'costCents', 'costAmountCents', 'costBasis'].some((key) => key in position),
    ]),
    [['festpreis', festpreisV1, 'flat_rate', 15000, false]],
  );
}

// A Festpreis job whose only booking has no end holds no approved hour, and its review still names the booking.
ended = false;
const open = await readBillingReview(work(festpreisJob));
assert.ok(open.success);
assert.equal(open.review.festpreis?.handedOn.billable, 15000);
assert.deepEqual(
  [open.review.time, open.review.omittedTime],
  [[], { targetType: 'job', href: '/auftraege/AUF-1', withoutEnd: 1, pending: 0 }],
);
