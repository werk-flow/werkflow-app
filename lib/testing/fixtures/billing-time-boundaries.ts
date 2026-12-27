// Approved time and travel in the billing review's action and reads over the
// in-memory database: a field worker reads no one's time through them, and
// another organization's job reads none; the review prices time by the
// customer's own hourly rate, else the list rate, and a credit by the billed
// price; a time step carries the approved hours and the time revision the
// action read before the time, never the client's, and the Leistung of its
// rate; a time source of a job outside the work never reaches the save; the
// reader for invoice drafts names no person.
// supabase/tests/billing_step_time.sql proves the function's checks.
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

const ownJob = '95600000-0000-4000-8000-000000000201';
const foreignJob = '95600000-0000-4000-8000-000000000209';
const otherJob = '95600000-0000-4000-8000-000000000202';
const lena = '95600000-0000-4000-8000-000000000301';
const monteurstunde = '95600000-0000-4000-8000-000000000401';
const offerId = '95600000-0000-4000-8000-000000000102';
const stepId = '95600000-0000-4000-8000-000000000501';
const lenaTime = `${ownJob}:${lena}`;
const project = '95600000-0000-4000-8000-000000000211';
const projectJob = '95600000-0000-4000-8000-000000000212';
/** An earlier Leistung by number whose first price starts later: it prefills nothing. */
const unpriced = '95600000-0000-4000-8000-000000000400';

const runningSegment = '95600000-0000-4000-8000-000000000603';

const world = installActionWorld({
  jobs: [
    {
      id: ownJob,
      organization_id: ORGANIZATION_A,
      project_id: null,
      job_number: 'AUF-1',
      title: 'Heizung',
      job_project: null,
      client: null,
    },
    {
      id: foreignJob,
      organization_id: ORGANIZATION_B,
      project_id: null,
      job_number: 'AUF-9',
      title: 'Fremd',
      job_project: null,
      client: null,
    },
  ],
  projects: [
    { id: project, organization_id: ORGANIZATION_A, project_number: 'PRJ-1', name: 'Neubau', client: null },
  ],
  // It was captured on another job and moved to this one by a correction, and it still runs.
  time_segments: [{ id: runningSegment, organization_id: ORGANIZATION_A, job_id: otherJob, ended_at: null }],
  time_timeline_revisions: [{ organization_id: ORGANIZATION_A, revision: 7 }],
  leistungen: [
    {
      id: unpriced,
      organization_id: ORGANIZATION_A,
      leistung_number: 'L-0',
      kind: 'arbeit',
      unit: 'hour',
      archived_at: null,
    },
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
});

// Lena's approved 2 h on the job, as the job's time read returns it, which the test counts, and the
// evening of time that still runs, which bills nothing.
const timeReads: string[] = [];
function approved(id: string, entryType: 'clock_in' | 'clock_out', timestamp: string): TimeEntry {
  return {
    id,
    userId: lena,
    organizationId: ORGANIZATION_A,
    entryType,
    timestamp,
    isManual: false,
    jobId: ownJob,
    status: 'approved',
    reviewedBy: null,
    reviewedAt: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}
let projectJobs: { jobId: string; entries: TimeEntry[] }[] = [];
mock.module('@/lib/time-tracking/entry-read-actions', () => ({
  getTimeEntriesForJob: async (jobId: string) => {
    timeReads.push(jobId);
    return {
      success: true,
      entries: [
        approved('95600000-0000-4000-8000-000000000601', 'clock_in', '2026-11-30T07:00:00.000Z'),
        approved('95600000-0000-4000-8000-000000000602', 'clock_out', '2026-11-30T09:00:00.000Z'),
        ...(['clock_in', 'clock_out'] as const).map((type, index) => ({
          ...approved(`running-${type}`, type, `2026-11-30T${20 + 3 * index}:00:00.000Z`),
          canonicalSegmentId: runningSegment,
        })),
      ],
      participants: [],
    };
  },
  getTimeEntriesForProjectJobs: async () => ({ success: true, jobs: projectJobs }),
}));

const { saveBillingStep, saveRemainingBillingStep } = await import('@/lib/orders/billing-actions');
const { readBillingReview, readReviewedPositions } = await import('@/lib/orders/billing-reads');

/** The customer's condition: an own hourly rate of 60 € for the Monteurstunde, or none. */
let ownRate: number | null = 6000;
/** What earlier steps handed on of Lena's time. */
let handedOn = { billable: '0', excluded: '0' };
/** Lena's travel a step handed on and a later one credited in full: settled at 0. */
let settledTravel = false;
const review = () => ({
  projectOrdered: false,
  orders: [{ id: '95600000-0000-4000-8000-000000000101', offerId, offerNumber: 'ANG-2026-021', lines: [] }],
  changes: [],
  material: [],
  timeJobs: [{ id: ownJob, number: 'AUF-1', title: 'Heizung' }],
  time: [
    {
      kind: 'time',
      jobId: ownJob,
      userId: lena,
      ...handedOn,
      lastPrice: { unitPriceCents: 7200, priceQuantity: 1, taxRateBasisPoints: 1900, held: '2.500' },
    },
    ...(settledTravel
      ? [{ kind: 'travel', jobId: ownJob, userId: lena, billable: '0.000', excluded: '0', lastPrice: null }]
      : []),
  ],
  steps:
    handedOn.billable === '0'
      ? []
      : [
          {
            id: stepId,
            number: 1,
            correctsStepId: null,
            createdAt: '2026-12-01T08:00:00+00:00',
            createdBy: null,
            positions: [
              {
                id: '95600000-0000-4000-8000-000000000502',
                sourceKind: 'time',
                sourceId: lenaTime,
                name: 'Arbeitszeit',
                quantity: handedOn.billable,
                unit: 'hour',
                unitLabel: 'Std',
                decision: 'billable',
                exclusionReason: null,
                unitPriceCents: 7200,
                priceQuantity: 1,
                taxRateBasisPoints: 1900,
                amountCents: 18000,
                costAmountCents: 4200,
                costPriceQuantity: 1,
              },
            ],
          },
        ],
});
world.rpc = ({ name, args }) => {
  if (name === 'get_billing_review') {
    if (args.p_organization_id === ORGANIZATION_A && args.p_work_id === project)
      return {
        data: {
          ...review(),
          timeJobs: [
            { id: projectJob, number: 'AUF-2', title: 'Rohbau' },
            { id: otherJob, number: 'AUF-3', title: 'Bad' },
          ],
          time: [],
        },
        error: null,
      };
    if (args.p_organization_id !== ORGANIZATION_A || args.p_work_id !== ownJob)
      return {
        data: {
          projectOrdered: false,
          orders: [],
          changes: [],
          material: [],
          timeJobs: [],
          time: [],
          steps: [],
        },
        error: null,
      };
    return { data: review(), error: null };
  }
  if (name === 'leistung_prices_on_day')
    return {
      data: [
        {
          leistung_id: unpriced,
          unit: 'hour',
          tax_rate_basis_points: 1900,
          price_version_id: null,
          valid_from: null,
          sale_price_cents: null,
          cost_rate_cents: null,
        },
        {
          leistung_id: monteurstunde,
          unit: 'hour',
          tax_rate_basis_points: 1900,
          price_version_id: '95600000-0000-4000-8000-000000000402',
          valid_from: '2026-01-01',
          sale_price_cents: 6800,
          cost_rate_cents: 4200,
        },
      ],
      error: null,
    };
  if (name === 'get_offer_price_condition')
    return {
      data: {
        condition:
          ownRate === null
            ? null
            : {
                id: '95600000-0000-4000-8000-000000000403',
                version: 1,
                validFrom: '2026-01-01',
                materialDiscountTenths: 0,
                arbeitDiscountTenths: 0,
                anfahrtDiscountTenths: 0,
                ownPriceCents: args.p_leistung_id === monteurstunde ? ownRate : null,
              },
      },
      error: null,
    };
  if (name === 'save_billing_step') return { data: { stepId, number: 1, replay: false }, error: null };
  return { data: null, error: { code: 'P0001', message: `unexpected_function_${name}` } };
};

const own = { targetType: 'job', targetId: ownJob } as const;
const timeStep = (work: string, sourceId = lenaTime, quantity = '1.5') =>
  saveBillingStep({
    work: { targetType: 'job', targetId: work },
    expectedSteps: 0,
    attemptKey: '96600000-0000-4000-8000-000000000101',
    correction: null,
    positions: [
      {
        sourceKind: 'time',
        sourceId,
        quantity,
        decision: 'billable',
        reason: null,
        unitPriceCents: 6500,
        priceQuantity: 1,
      },
    ],
  });

// A field worker reads and saves no one's time through the review; no time is read.
signInAs(world, 'employee');
await assertRefused(
  world,
  [
    ['saveBillingStep', () => timeStep(ownJob)],
    ['readBillingReview', () => readBillingReview(own)],
  ],
  { success: false, error: 'not_authorized' },
  'none',
);
assert.deepEqual(timeReads, [], 'the employee read time through the review');

for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  ownRate = 6000;
  handedOn = { billable: '0', excluded: '0' };
  // Another organization's job: nothing is read of its time and nothing is saved.
  world.rpcCalls.length = 0;
  timeReads.length = 0;
  assert.deepEqual(await readBillingReview({ targetType: 'job', targetId: foreignJob }), {
    success: false,
    error: 'work_not_found',
  });
  assert.deepEqual(await timeStep(foreignJob, `${foreignJob}:${lena}`), {
    success: false,
    error: 'work_not_found',
  });
  assert.deepEqual(timeReads, [], `${role}: a foreign job's time was read`);
  assert.ok(world.rpcCalls.every((call) => call.name !== 'save_billing_step'));

  // Lena's 2 h, priced by the customer's own hourly rate, with the rate's cost and Lena's name.
  const read = await readBillingReview(own);
  assert.ok(read.success);
  assert.deepEqual(read.review.timeRevision, 7);
  assert.deepEqual(
    read.review.time.map(({ id, name, detail, available, price, rateLeistungId, cost }) => ({
      id,
      name,
      detail,
      available,
      price,
      rateLeistungId,
      cost,
    })),
    [
      {
        id: lenaTime,
        name: 'Arbeitszeit',
        detail: 'Lena Monteurin',
        available: 2000,
        price: { unitPriceCents: 6000, priceQuantity: 1, taxRateBasisPoints: 1900 },
        rateLeistungId: monteurstunde,
        cost: { amountCents: 4200, priceQuantity: 1 },
      },
    ],
  );
  // Without the customer's own rate, the list rate.
  ownRate = null;
  const listed = await readBillingReview(own);
  assert.ok(listed.success);
  assert.equal(listed.review.time[0]?.price?.unitPriceCents, 6800);

  // The step carries the hours and the revision the action read, and the office's price.
  world.rpcCalls.length = 0;
  assert.deepEqual(await timeStep(ownJob), { success: true, stepId, number: 1 });
  const save = world.rpcCalls.find((call) => call.name === 'save_billing_step');
  assert.equal(save?.args.p_time_revision, 7);
  assert.equal(save?.args.p_organization_id, ORGANIZATION_A);
  assert.equal(save?.args.p_actor_id, CALLER_ID);
  assert.deepEqual(save?.args.p_positions, [
    {
      sourceKind: 'time',
      sourceId: lenaTime,
      quantity: '1.5',
      decision: 'billable',
      reason: null,
      unitPriceCents: 6500,
      priceQuantity: 1,
      taxRateBasisPoints: 1900,
      amountCents: 9750,
      unitLabel: 'Std',
      name: 'Arbeitszeit',
      available: '2',
      rateLeistungId: monteurstunde,
    },
  ]);

  // Time of a job outside the work never reaches the save.
  world.rpcCalls.length = 0;
  assert.deepEqual(await timeStep(ownJob, `${otherJob}:${lena}`), {
    success: false,
    error: 'source_not_found',
  });
  assert.equal(world.rpcCalls.filter((call) => call.name === 'save_billing_step').length, 0);

  // A Zeitkorrektur lowered Lena's time to 2 h after a step billed 2,5 h: the review shows the
  // credit of 0,5 h at the billed 72 €, and the history names Lena.
  handedOn = { billable: '2.500', excluded: '0' };
  const lowered = await readBillingReview(own);
  assert.ok(lowered.success);
  assert.deepEqual(
    lowered.review.time.map(({ available, handedOn: handed, price }) => ({ available, handed, price })),
    [
      {
        available: 2000,
        handed: { billable: 2500, excluded: 0 },
        price: { unitPriceCents: 7200, priceQuantity: 1, taxRateBasisPoints: 1900 },
      },
    ],
  );
  assert.equal(lowered.review.steps[0]?.positions[0]?.detail, 'Lena Monteurin');

  // The reader for invoice drafts passes the time position on without its person or cost: its
  // source is its job.
  const positions = await readReviewedPositions(own);
  assert.ok(positions.success);
  assert.deepEqual(
    positions.positions.map((position) => [
      position.sourceKind,
      position.sourceId,
      ['detail', 'costCents', 'costAmountCents', 'costBasis'].some((key) => key in position),
    ]),
    [['time', ownJob, false]],
  );
}

signInAs(world, 'admin');
handedOn = { billable: '0', excluded: '0' };
// A project read that misses one of the project's jobs is a failed read, never 0 h of that job.
assert.deepEqual(await readBillingReview({ targetType: 'project', targetId: project }), {
  success: false,
  error: 'load_failed',
});

// Travel a step handed on and a later one credited in full stays a source at 0, so a retried save of
// that credit finds it and replays.
settledTravel = true;
const settled = await readBillingReview(own);
assert.ok(settled.success);
assert.deepEqual(
  settled.review.time.map(({ kind, available, handedOn: handed }) => ({ kind, available, handed })),
  [
    { kind: 'time', available: 2000, handed: { billable: 0, excluded: 0 } },
    { kind: 'travel', available: 0, handed: { billable: 0, excluded: 0 } },
  ],
);
settledTravel = false;

// Keep an approved hour beside each omission. Only the warning and its destination change.
const hour = (['clock_in', 'clock_out'] as const).map((type, index) => ({
  ...approved(type, type, `2026-11-29T0${7 + index}:00:00Z`),
  jobId: projectJob,
}));
const start = { ...approved('start', 'clock_in', '2026-11-30T12:00:00Z'), jobId: projectJob };
const end = { ...approved('end', 'clock_out', '2026-11-30T13:00:00Z'), jobId: projectJob };
const pending = { ...start, status: 'pending' as const };
const midnight = '2026-11-30T23:00:00Z';
const night = [start, { ...end, timestamp: midnight }, { ...start, id: 'continued', timestamp: midnight }];
const oneJob = { targetType: 'job', href: '/auftraege/projekt/PRJ-1/AUF-2', withoutEnd: 1, pending: 0 };
const waiting = { ...oneJob, withoutEnd: 0, pending: 1 };
const twoJobs = { targetType: 'project', href: '/auftraege/projekt/PRJ-1', withoutEnd: 1, pending: 1 };
const overnight = night.map((entry) => ({ ...entry, canonicalSegmentId: runningSegment }));
const nightEnd = { ...end, id: 'night-end', timestamp: '2026-12-01T01:00:00Z' };
const pendingNight = [...night, nightEnd].map((entry) => ({
  ...entry,
  canonicalSegmentId: 'night',
  status: 'pending' as const,
}));
const rejected = [start, end].map((entry) => ({ ...entry, status: 'rejected' as const }));
const secondJob = [pending, end].map((entry) => ({ ...entry, jobId: otherJob }));
const cases = [
  ['without an end', [start], [], oneJob],
  ['only the end awaits approval', [start, { ...end, status: 'pending' }], [], waiting],
  ['without an end or approval', [pending], [], oneJob],
  ['one night across midnight', overnight, [], oneJob],
  ['one pending night', pendingNight, [], waiting],
  ['rejected', rejected, [], null],
  ['two jobs', [start], secondJob, twoJobs],
  ['all approved', [], [], null],
] as const;
const work = { targetType: 'project', targetId: project } as const;
for (const [name, first, second, expected] of cases) {
  projectJobs = [
    { jobId: projectJob, entries: [...hour, ...first] },
    { jobId: otherJob, entries: [...second] },
  ];
  const result = await readBillingReview(work);
  assert.ok(result.success, name);
  assert.deepEqual(
    result.review.time.map(({ available }) => available),
    [1000],
    name,
  );
  assert.deepEqual(result.review.omittedTime, expected, name);

  // The shortcut reports the same omissions and always saves just the approved hour.
  world.rpcCalls.length = 0;
  const step = await saveRemainingBillingStep({ work, attemptKey: crypto.randomUUID() });
  assert.deepEqual(step, { success: true, stepId, number: 1, omittedTime: expected }, name);
  assert.equal(world.rpcCalls.filter((call) => call.name === 'get_billing_review').length, 1, name);
  const positions = world.rpcCalls.find((call) => call.name === 'save_billing_step')?.args.p_positions;
  assert.deepEqual(
    positions,
    [
      {
        sourceKind: 'time',
        sourceId: `${projectJob}:${lena}`,
        name: 'Arbeitszeit – Rohbau',
        available: '1',
        quantity: '1',
        decision: 'billable',
        reason: null,
        unitPriceCents: 6800,
        priceQuantity: 1,
        taxRateBasisPoints: 1900,
        amountCents: 6800,
        unitLabel: 'Std',
        rateLeistungId: monteurstunde,
      },
    ],
    name,
  );
}
assert.deepEqual(settled.review.omittedTime, { ...oneJob, href: '/auftraege/AUF-1' });

// A concurrent press bills both approved hours after the retry's first lookup.
// The later review sees an open booking that may not have existed at the save.
const attemptKey = crypto.randomUUID();
world.readAnswers.set('billing_steps', () => {
  world.readAnswers.delete('billing_steps');
  handedOn = { billable: '2.000', excluded: '0' };
  world.tables.billing_steps = [
    {
      id: stepId,
      number: 1,
      organization_id: ORGANIZATION_A,
      created_by: CALLER_ID,
      job_id: ownJob,
      attempt_key: attemptKey,
    },
  ];
  return { data: null, error: null };
});
world.rpcCalls.length = 0;
assert.deepEqual(
  await saveRemainingBillingStep({ work: own, attemptKey }),
  {
    success: true,
    stepId,
    number: 1,
    omittedTime: null,
  },
  'a recovered step never carries omissions from a later review',
);
assert.ok(world.rpcCalls.every((call) => call.name !== 'save_billing_step'));
