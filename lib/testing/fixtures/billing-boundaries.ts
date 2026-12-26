// The billing review's action and reads over the in-memory database: a field
// worker saves and reads nothing; another organization's job is refused before
// the save is called; the save carries the caller's own organization and
// person, an order or released change line's own price and the amount of E1's
// line rule, never a price the client sent for it, and a new position never a cost, which the
// database reads under its lock; only a new material position needs today's
// article prices; the reader for invoice drafts carries no cost.
// supabase/tests/billing_steps.sql proves the functions' refusals, grants and bounds.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
import { z } from '@/lib/zod';
import { assertRefused } from './operations-boundary-refusals';

const ownJob = '95300000-0000-4000-8000-000000000201';
const foreignJob = '95300000-0000-4000-8000-000000000209';
const malformedJob = '95300000-0000-4000-8000-000000000202';
const foreignCustomerJob = '95300000-0000-4000-8000-000000000203';
const ownCustomer = '95300000-0000-4000-8000-000000000021';
const foreignCustomer = '95300000-0000-4000-8000-000000000029';
const orderLine = '95300000-0000-4000-8000-000000000301';
const changeLine = '95300000-0000-4000-8000-000000000302';
/** A change line of a Nachtrag disputed since: the review no longer lists it. */
const disputedLine = '95300000-0000-4000-8000-000000000303';
const savedAttempt = '96300000-0000-4000-8000-000000000111';
const stepId = '95300000-0000-4000-8000-000000000401';
const pipeLine = '95300000-0000-4000-8000-000000000601';
const pipeItem = '95300000-0000-4000-8000-000000000701';

const world = installActionWorld({
  jobs: [
    // job_project and client: the embeds of the header read, which the in-memory database does not resolve.
    {
      id: ownJob,
      organization_id: ORGANIZATION_A,
      project_id: null,
      job_number: 'AUF-1',
      title: 'Heizung',
      job_project: null,
      client: { id: ownCustomer, name: 'Max Mustermann', organization_id: ORGANIZATION_A },
    },
    // A row that points at another organization's customer.
    {
      id: foreignCustomerJob,
      organization_id: ORGANIZATION_A,
      project_id: null,
      job_number: 'AUF-3',
      title: 'Bad',
      job_project: null,
      client: { id: foreignCustomer, name: 'Fremder Kunde', organization_id: ORGANIZATION_B },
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
    // A row the header schema refuses: a number where the title belongs.
    {
      id: malformedJob,
      organization_id: ORGANIZATION_A,
      project_id: null,
      job_number: 'AUF-2',
      title: 42,
      job_project: null,
      client: null,
    },
  ],
  projects: [],
  // The step a press saved before its answer was lost.
  billing_steps: [
    {
      id: stepId,
      organization_id: ORGANIZATION_A,
      job_id: ownJob,
      project_id: null,
      number: 1,
      attempt_key: savedAttempt,
      created_by: CALLER_ID,
    },
  ],
  // 10 m pipe used on the own job at 8 € per meter.
  job_material_lines: [
    {
      id: pipeLine,
      organization_id: ORGANIZATION_A,
      job_id: ownJob,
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
      id: '95300000-0000-4000-8000-000000000801',
      organization_id: ORGANIZATION_A,
      job_id: ownJob,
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

const revalidated: string[] = [];
mock.module('next/cache', () => ({
  updateTag: () => {},
  revalidatePath: (path: string) => revalidated.push(path),
  revalidateTag: () => {},
}));

const { saveBillingStep } = await import('@/lib/orders/billing-actions');
const { readBillingReview, readReviewedPositions } = await import('@/lib/orders/billing-reads');

// The review as get_billing_review answers it: 12,5 m ordered pipe with 5 m handed on, one step.
const reviewAnswer = {
  projectOrdered: false,
  orders: [
    {
      id: '95300000-0000-4000-8000-000000000101',
      offerId: '95300000-0000-4000-8000-000000000102',
      offerNumber: 'ANG-2026-014',
      lines: [
        {
          id: orderLine,
          number: '1.2',
          name: 'Kupferrohr 15 mm',
          quantity: '12.500',
          unit: 'meter',
          unitLabel: 'm',
          unitPriceCents: 1250,
          priceQuantity: 1,
          taxRateBasisPoints: 1900,
          billable: '5.000',
          excluded: '0',
        },
      ],
    },
  ],
  // A released Nachtrag's radiator, 2 Stk at 450 €, one handed on.
  changes: [
    {
      id: '95300000-0000-4000-8000-000000000901',
      offerNumber: 'ANG-2026-022',
      title: 'Zusätzlicher Heizkörper Bad',
      lines: [
        {
          id: changeLine,
          number: '1.1',
          name: 'Heizkörper 600 x 1000',
          quantity: '2.000',
          unit: 'piece',
          unitLabel: 'Stk.',
          unitPriceCents: 45000,
          priceQuantity: 1,
          taxRateBasisPoints: 1900,
          billable: '1.000',
          excluded: '0',
        },
      ],
    },
  ],
  material: [{ lineId: pipeLine, fromOrder: false, articleBillable: true, billable: '0', excluded: '2.500' }],
  timeJobs: [],
  time: [],
  steps: [
    {
      id: stepId,
      number: 1,
      correctsStepId: null,
      createdAt: '2026-12-02T08:00:00+00:00',
      createdBy: { firstName: 'Max', lastName: 'Mustermann', email: null },
      positions: [
        {
          id: '95300000-0000-4000-8000-000000000501',
          sourceKind: 'material',
          sourceId: pipeLine,
          name: 'Kupferrohr 15 mm',
          quantity: '2.500',
          unit: 'meter',
          unitLabel: 'm',
          decision: 'excluded',
          exclusionReason: 'Gewährleistung',
          unitPriceCents: 1500,
          priceQuantity: 1,
          taxRateBasisPoints: 1900,
          amountCents: 3750,
          costAmountCents: 800,
          costPriceQuantity: 1,
        },
        {
          id: '95300000-0000-4000-8000-000000000504',
          sourceKind: 'nachtrag',
          sourceId: changeLine,
          name: 'Heizkörper 600 x 1000',
          quantity: '1.000',
          unit: 'piece',
          unitLabel: 'Stk.',
          decision: 'billable',
          exclusionReason: null,
          unitPriceCents: 45000,
          priceQuantity: 1,
          taxRateBasisPoints: 1900,
          amountCents: 45000,
          costAmountCents: null,
          costPriceQuantity: null,
        },
      ],
    },
  ],
};
// Today's article prices, unless a check makes their read fail.
let pricesFail = false;
world.rpc = ({ name, args }) => {
  if (name === 'read_inventory_item_prices_on_day')
    return pricesFail
      ? { data: null, error: { code: '08006', message: 'connection failure' } }
      : { data: [], error: null };
  if (name === 'get_offer_price_condition') return { data: { condition: null }, error: null };
  if (name === 'get_billing_review') {
    if (
      args.p_organization_id !== ORGANIZATION_A ||
      (args.p_work_id !== ownJob && args.p_work_id !== foreignCustomerJob)
    )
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
    return { data: structuredClone(reviewAnswer), error: null };
  }
  if (name === 'save_billing_step') return { data: { stepId, number: 2, replay: false }, error: null };
  return { data: null, error: { code: 'P0001', message: `unexpected_function_${name}` } };
};

const step = (work: string, unitPriceCents = 1) =>
  saveBillingStep({
    work: { targetType: 'job', targetId: work },
    expectedSteps: 1,
    attemptKey: '96300000-0000-4000-8000-000000000101',
    correction: null,
    positions: [
      {
        sourceKind: 'auftragsumfang',
        sourceId: orderLine,
        quantity: '2.5',
        decision: 'billable',
        reason: null,
        unitPriceCents,
        priceQuantity: 1,
      },
    ],
  });
const own = { targetType: 'job', targetId: ownJob } as const;

/** A position as the action hands it to save_billing_step, every field kept. */
const savedPositionsSchema = z.array(z.object({ amountCents: z.number().int() }).catchall(z.unknown()));

// A field worker saves and reads nothing; nothing reaches the database.
signInAs(world, 'employee');
await assertRefused(
  world,
  [
    ['saveBillingStep', () => step(ownJob)],
    ['readBillingReview', () => readBillingReview(own)],
    ['readReviewedPositions', () => readReviewedPositions(own)],
  ],
  { success: false, error: 'not_authorized' },
  'none',
);

for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  // Another organization's job: its review is not found, and the save is never called.
  world.rpcCalls.length = 0;
  assert.deepEqual(await readBillingReview({ targetType: 'job', targetId: foreignJob }), {
    success: false,
    error: 'work_not_found',
  });
  assert.deepEqual(await step(foreignJob), { success: false, error: 'work_not_found' });
  assert.deepEqual(await readReviewedPositions({ targetType: 'job', targetId: foreignJob }), {
    success: false,
    error: 'work_not_found',
  });
  assert.ok(
    world.rpcCalls.every(
      (call) => call.name !== 'save_billing_step' && call.args.p_organization_id === ORGANIZATION_A,
    ),
    `${role}: a foreign job reached the save or another organization`,
  );

  // The own job: the step carries the caller, the line's own price and its amount.
  world.rpcCalls.length = 0;
  assert.deepEqual(await step(ownJob), { success: true, stepId, number: 2 });
  const save = world.rpcCalls.find((call) => call.name === 'save_billing_step');
  assert.deepEqual(save?.args, {
    p_actor_id: CALLER_ID,
    p_organization_id: ORGANIZATION_A,
    p_kind: 'job',
    p_work_id: ownJob,
    p_expected_steps: 1,
    p_attempt_key: '96300000-0000-4000-8000-000000000101',
    p_corrects_step_id: null,
    p_positions: [
      {
        sourceKind: 'auftragsumfang',
        sourceId: orderLine,
        quantity: '2.5',
        decision: 'billable',
        reason: null,
        unitPriceCents: 1250,
        priceQuantity: 1,
        taxRateBasisPoints: 1900,
        amountCents: 3125,
        unitLabel: 'm',
      },
    ],
  });

  // A correction hands back at the corrected position's frozen price, VAT rate and cost, whatever
  // the client sent.
  world.rpcCalls.length = 0;
  assert.deepEqual(
    await saveBillingStep({
      work: own,
      expectedSteps: 1,
      attemptKey: '96300000-0000-4000-8000-000000000104',
      positions: [],
      correction: {
        stepId,
        handBack: [{ positionId: '95300000-0000-4000-8000-000000000501', quantity: '-1' }],
      },
    }),
    { success: true, stepId, number: 2 },
  );
  assert.deepEqual(world.rpcCalls.find((call) => call.name === 'save_billing_step')?.args.p_positions, [
    {
      sourceKind: 'material',
      sourceId: pipeLine,
      quantity: '-1',
      decision: 'excluded',
      reason: 'Gewährleistung',
      unitPriceCents: 1500,
      priceQuantity: 1,
      taxRateBasisPoints: 1900,
      amountCents: -1500,
      costAmountCents: 800,
      costPriceQuantity: 1,
      unitLabel: 'm',
    },
  ]);

  // A return of everything in parts reconciles to 0: 1 Stk at 0,01 € holds 1 cent. Its first half
  // back leaves 0,5 Stk, still worth 1 cent, so it hands back none; the second half hands back the
  // cent. Valued per part, each half would hand back a cent and leave -1.
  const cent = {
    ...reviewAnswer.steps[0]?.positions[0],
    id: '95300000-0000-4000-8000-000000000502',
    quantity: '1.000',
    decision: 'billable',
    exclusionReason: null,
    unitPriceCents: 1,
    amountCents: 1,
    costAmountCents: null,
    costPriceQuantity: null,
  };
  const previousRpc = world.rpc;
  let centSteps: unknown[] = [{ ...reviewAnswer.steps[0], positions: [cent] }];
  world.rpc = (call) =>
    call.name === 'get_billing_review'
      ? { data: structuredClone({ ...reviewAnswer, steps: centSteps }), error: null }
      : previousRpc(call);
  const handBackHalf = async (expectedSteps: number, attemptKey: string) => {
    world.rpcCalls.length = 0;
    assert.deepEqual(
      await saveBillingStep({
        work: own,
        expectedSteps,
        attemptKey,
        positions: [],
        correction: { stepId, handBack: [{ positionId: cent.id, quantity: '-0.5' }] },
      }),
      { success: true, stepId, number: 2 },
    );
    const [position] = savedPositionsSchema.parse(
      world.rpcCalls.find((call) => call.name === 'save_billing_step')?.args.p_positions,
    );
    assert.ok(position, 'the correction carried no position');
    return position;
  };
  const firstHalf = await handBackHalf(1, '96300000-0000-4000-8000-000000000105');
  assert.deepEqual(firstHalf, {
    sourceKind: 'material',
    sourceId: pipeLine,
    quantity: '-0.5',
    decision: 'billable',
    reason: null,
    unitPriceCents: 1,
    priceQuantity: 1,
    taxRateBasisPoints: 1900,
    amountCents: 0,
    costAmountCents: null,
    costPriceQuantity: null,
    unitLabel: 'm',
  });
  // The page then reads the first half back as the step it saved.
  centSteps = [
    ...centSteps,
    {
      ...reviewAnswer.steps[0],
      id: '95300000-0000-4000-8000-000000000402',
      number: 2,
      correctsStepId: stepId,
      positions: [
        {
          ...cent,
          id: '95300000-0000-4000-8000-000000000503',
          quantity: '-0.500',
          amountCents: firstHalf.amountCents,
        },
      ],
    },
  ];
  const secondHalf = await handBackHalf(2, '96300000-0000-4000-8000-000000000106');
  assert.deepEqual([firstHalf.amountCents, secondHalf.amountCents], [0, -1]);
  assert.equal(cent.amountCents + firstHalf.amountCents + secondHalf.amountCents, 0);
  world.rpc = previousRpc;

  // The office's review values the kept cost from the frozen basis the database returns:
  // 2,5 m at 8 € per meter.
  const review = await readBillingReview(own, { material: false, time: false });
  assert.ok(review.success);
  // The page names the work's own customer, never another organization's.
  assert.deepEqual(review.review.work.customer, { id: ownCustomer, name: 'Max Mustermann' });
  const foreignCustomerReview = await readBillingReview(
    { targetType: 'job', targetId: foreignCustomerJob },
    { material: false, time: false },
  );
  assert.ok(foreignCustomerReview.success);
  assert.equal(foreignCustomerReview.review.work.customer, null);
  assert.deepEqual(
    review.review.steps[0]?.positions.map(({ costCents, costBasis }) => ({ costCents, costBasis })),
    [
      { costCents: 2000, costBasis: { amountCents: 800, priceQuantity: 1 } },
      { costCents: null, costBasis: null },
    ],
  );
  // The released change's line is a source of its own kind at its own price, with what remains.
  assert.deepEqual(
    review.review.changes.map((change) =>
      change.sources.map(({ kind, id, price, available, handedOn }) => ({
        kind,
        id,
        price,
        available,
        handedOn,
      })),
    ),
    [
      [
        {
          kind: 'nachtrag',
          id: changeLine,
          price: { unitPriceCents: 45000, priceQuantity: 1, taxRateBasisPoints: 1900 },
          available: 2_000,
          handedOn: { billable: 1_000, excluded: 0 },
        },
      ],
    ],
  );

  // The reader for invoice drafts names each position's step and source, and carries no cost.
  const positions = await readReviewedPositions(own);
  assert.ok(positions.success);
  assert.deepEqual(
    positions.positions.map((position) => [
      position.stepId,
      position.stepNumber,
      position.sourceKind,
      position.sourceId,
      ['costCents', 'costAmountCents', 'costPriceQuantity', 'costBasis'].some((key) => key in position),
    ]),
    [
      [stepId, 1, 'material', pipeLine, false],
      [stepId, 1, 'nachtrag', changeLine, false],
    ],
  );

  // A change line saves at its own price and amount, never at the price the client sent.
  world.rpcCalls.length = 0;
  assert.deepEqual(
    await saveBillingStep({
      work: own,
      expectedSteps: 1,
      attemptKey: '96300000-0000-4000-8000-000000000110',
      correction: null,
      positions: [
        {
          sourceKind: 'nachtrag',
          sourceId: changeLine,
          quantity: '1',
          decision: 'billable',
          reason: null,
          unitPriceCents: 1,
          priceQuantity: 1,
        },
      ],
    }),
    { success: true, stepId, number: 2 },
  );
  assert.deepEqual(world.rpcCalls.find((call) => call.name === 'save_billing_step')?.args.p_positions, [
    {
      sourceKind: 'nachtrag',
      sourceId: changeLine,
      quantity: '1',
      decision: 'billable',
      reason: null,
      unitPriceCents: 45000,
      priceQuantity: 1,
      taxRateBasisPoints: 1900,
      amountCents: 45000,
      unitLabel: 'Stk.',
    },
  ]);
}

// A source of no order or material of the work, and an excluded position without its reason,
// never reach the save.
signInAs(world, 'admin');
world.rpcCalls.length = 0;
assert.deepEqual(
  await saveBillingStep({
    work: own,
    expectedSteps: 1,
    attemptKey: '96300000-0000-4000-8000-000000000102',
    correction: null,
    positions: [
      {
        sourceKind: 'material',
        sourceId: orderLine,
        quantity: '1',
        decision: 'billable',
        reason: null,
        unitPriceCents: 100,
        priceQuantity: 1,
      },
    ],
  }),
  { success: false, error: 'source_not_found' },
);
assert.deepEqual(
  await saveBillingStep({
    work: own,
    expectedSteps: 1,
    attemptKey: '96300000-0000-4000-8000-000000000103',
    correction: null,
    positions: [
      {
        sourceKind: 'auftragsumfang',
        sourceId: orderLine,
        quantity: '1',
        decision: 'excluded',
        reason: '  ',
        unitPriceCents: 0,
        priceQuantity: 1,
      },
    ],
  }),
  { success: false, error: 'invalid_input' },
);
assert.equal(world.rpcCalls.filter((call) => call.name === 'save_billing_step').length, 0);

// A press retried after a lost answer whose Nachtrag was disputed since: its saved step answers it;
// under a new key the line is no source of the work any more.
const disputedStep = (attemptKey: string) =>
  saveBillingStep({
    work: own,
    expectedSteps: 0,
    attemptKey,
    correction: null,
    positions: [
      {
        sourceKind: 'nachtrag',
        sourceId: disputedLine,
        quantity: '1',
        decision: 'billable',
        reason: null,
        unitPriceCents: 45000,
        priceQuantity: 1,
      },
    ],
  });
revalidated.length = 0;
assert.deepEqual(await disputedStep(savedAttempt), { success: true, stepId, number: 1 });
assert.deepEqual(
  revalidated,
  [`/auftraege/abrechnung/auftrag/${ownJob}`],
  'a replayed save revalidates the billing review',
);
revalidated.length = 0;
assert.deepEqual(await disputedStep('96300000-0000-4000-8000-000000000112'), {
  success: false,
  error: 'source_not_found',
});
assert.deepEqual(revalidated, [], 'a refused save does not revalidate the billing review');
assert.equal(world.rpcCalls.filter((call) => call.name === 'save_billing_step').length, 0);

// A new material position carries the office's price and no cost: the database keeps its line's
// newest use's cost, read under its lock.
const usedPipe = {
  work: own,
  expectedSteps: 1,
  attemptKey: '96300000-0000-4000-8000-000000000107',
  correction: null,
  positions: [
    {
      sourceKind: 'material' as const,
      sourceId: pipeLine,
      quantity: '2',
      decision: 'billable' as const,
      reason: null,
      unitPriceCents: 1500,
      priceQuantity: 1 as const,
    },
  ],
};
world.rpcCalls.length = 0;
assert.deepEqual(await saveBillingStep(usedPipe), { success: true, stepId, number: 2 });
assert.deepEqual(world.rpcCalls.find((call) => call.name === 'save_billing_step')?.args.p_positions, [
  {
    sourceKind: 'material',
    sourceId: pipeLine,
    quantity: '2',
    decision: 'billable',
    reason: null,
    unitPriceCents: 1500,
    priceQuantity: 1,
    taxRateBasisPoints: 1900,
    amountCents: 3000,
    unitLabel: 'm',
  },
]);

// Today's article prices cannot be read: a new material position cannot be saved, but an order line
// keeps the order's price and a correction the corrected step's, so both save.
pricesFail = true;
world.rpcCalls.length = 0;
assert.deepEqual(await saveBillingStep({ ...usedPipe, attemptKey: '96300000-0000-4000-8000-000000000108' }), {
  success: false,
  error: 'load_failed',
});
assert.equal(world.rpcCalls.filter((call) => call.name === 'save_billing_step').length, 0);
assert.deepEqual(await step(ownJob, 1250), { success: true, stepId, number: 2 });
assert.deepEqual(
  await saveBillingStep({
    work: own,
    expectedSteps: 1,
    attemptKey: '96300000-0000-4000-8000-000000000109',
    positions: [],
    correction: {
      stepId,
      handBack: [{ positionId: '95300000-0000-4000-8000-000000000501', quantity: '-1' }],
    },
  }),
  { success: true, stepId, number: 2 },
);
pricesFail = false;

// A malformed work header is a failed read, never a page with whatever the row held.
assert.deepEqual(await readBillingReview({ targetType: 'job', targetId: malformedJob }), {
  success: false,
  error: 'load_failed',
});
