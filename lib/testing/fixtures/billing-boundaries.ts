// The billing review's action and reads over the in-memory database: a field
// worker saves and reads nothing; another organization's job is refused before
// the save is called; the save carries the caller's own organization and
// person, an order line's own price and the amount of E1's line rule, never a
// price the client sent for it; the reader for invoice drafts carries no cost.
// supabase/tests/billing_steps.sql proves the functions' refusals, grants and bounds.
import assert from 'node:assert/strict';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
import { assertRefused } from './operations-boundary-refusals';

const ownJob = '95300000-0000-4000-8000-000000000201';
const foreignJob = '95300000-0000-4000-8000-000000000209';
const orderLine = '95300000-0000-4000-8000-000000000301';
const stepId = '95300000-0000-4000-8000-000000000401';

const world = installActionWorld({
  jobs: [
    { id: ownJob, organization_id: ORGANIZATION_A, project_id: null, job_number: 'AUF-1', title: 'Heizung' },
    {
      id: foreignJob,
      organization_id: ORGANIZATION_B,
      project_id: null,
      job_number: 'AUF-9',
      title: 'Fremd',
    },
  ],
  projects: [],
  job_material_lines: [],
});

const { saveBillingStep } = await import('@/lib/orders/billing-actions');
const { readBillingReview, readReviewedPositions } = await import('@/lib/orders/billing-reads');

// The review as get_billing_review answers it: 12,5 m ordered pipe with 5 m handed on, one step.
const reviewAnswer = {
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
  material: [],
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
          sourceId: '95300000-0000-4000-8000-000000000601',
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
          costCents: 2000,
          costAmountCents: 800,
          costPriceQuantity: 1,
        },
      ],
    },
  ],
};
world.rpc = ({ name, args }) => {
  if (name === 'get_billing_review') {
    if (args.p_organization_id !== ORGANIZATION_A || args.p_work_id !== ownJob)
      return { data: { orders: [], material: [], steps: [] }, error: null };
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
        costCents: null,
        costAmountCents: null,
        costPriceQuantity: null,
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
      sourceId: '95300000-0000-4000-8000-000000000601',
      quantity: '-1',
      decision: 'excluded',
      reason: 'Gewährleistung',
      unitPriceCents: 1500,
      priceQuantity: 1,
      taxRateBasisPoints: 1900,
      amountCents: -1500,
      costCents: -800,
      costAmountCents: 800,
      costPriceQuantity: 1,
      unitLabel: 'm',
    },
  ]);

  // A return of everything in parts reconciles to 0: 1 Stk at 0,01 € held 1 cent and its first
  // half back already handed back that cent (0,5 Stk rounds to 1), so the second half hands back
  // none; valued per part, it would hand back another cent and leave -1.
  const cent = {
    ...reviewAnswer.steps[0]?.positions[0],
    id: '95300000-0000-4000-8000-000000000502',
    quantity: '1.000',
    decision: 'billable',
    exclusionReason: null,
    unitPriceCents: 1,
    amountCents: 1,
    costCents: null,
    costAmountCents: null,
    costPriceQuantity: null,
  };
  const halfBack = {
    ...cent,
    id: '95300000-0000-4000-8000-000000000503',
    quantity: '-0.500',
    amountCents: -1,
  };
  const correctionStep = {
    ...reviewAnswer.steps[0],
    id: '95300000-0000-4000-8000-000000000402',
    number: 2,
    correctsStepId: stepId,
    positions: [halfBack],
  };
  const answerWithCorrection = {
    ...reviewAnswer,
    steps: [{ ...reviewAnswer.steps[0], positions: [cent] }, correctionStep],
  };
  const previousRpc = world.rpc;
  world.rpc = (call) =>
    call.name === 'get_billing_review'
      ? { data: structuredClone(answerWithCorrection), error: null }
      : previousRpc(call);
  world.rpcCalls.length = 0;
  await saveBillingStep({
    work: own,
    expectedSteps: 2,
    attemptKey: '96300000-0000-4000-8000-000000000105',
    positions: [],
    correction: { stepId, handBack: [{ positionId: cent.id, quantity: '-0.5' }] },
  });
  assert.deepEqual(world.rpcCalls.find((call) => call.name === 'save_billing_step')?.args.p_positions, [
    {
      sourceKind: 'material',
      sourceId: '95300000-0000-4000-8000-000000000601',
      quantity: '-0.5',
      decision: 'billable',
      reason: null,
      unitPriceCents: 1,
      priceQuantity: 1,
      taxRateBasisPoints: 1900,
      amountCents: 0,
      costCents: null,
      costAmountCents: null,
      costPriceQuantity: null,
      unitLabel: 'm',
    },
  ]);
  world.rpc = previousRpc;

  // The reader for invoice drafts names each position's step and carries no cost.
  const positions = await readReviewedPositions(own);
  assert.ok(positions.success);
  assert.deepEqual(
    positions.positions.map((position) => [
      position.stepId,
      position.stepNumber,
      'costCents' in position || 'costAmountCents' in position || 'costBasis' in position,
    ]),
    [[stepId, 1, false]],
  );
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
