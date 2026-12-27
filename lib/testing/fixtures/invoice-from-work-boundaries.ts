// „Alles Offene abrechnen“ on a work over the in-memory database, with E2c's real
// draft action behind it: a field worker saves and drafts nothing; another
// organization's job is refused before any save; the one step carries the
// caller, everything that remains at the order line's own price and nothing
// a step handed on; the draft is E2c's Rechnung of that step under the press's
// key, the second call of the press. When the draft fails the step stays, and
// the same press again opens that step and retries only the draft, also when
// the first press commits between a retry's lookup and its review read.
// Once the draft opened, a press with new keys bills nothing twice, while that draft
// exists and after its deletion, and bills what became open since on a step of its own.
// Nothing remaining, or a remaining source without a price, saves no step. supabase/tests/billing_steps.sql
// proves that the database refuses a step beyond what remains.
import assert from 'node:assert/strict';
import { z } from '@/lib/zod';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
  tableRows,
} from './action-boundary-world';
import { assertRefused } from './operations-boundary-refusals';

const ownJob = '96400000-0000-4000-8000-000000000201';
const foreignJob = '96400000-0000-4000-8000-000000000209';
const boiler = '96400000-0000-4000-8000-000000000301';
const pipe = '96400000-0000-4000-8000-000000000302';
const earlierStep = '96400000-0000-4000-8000-000000000401';
const newStep = '96400000-0000-4000-8000-000000000402';
const laterStep = '96400000-0000-4000-8000-000000000403';
const draftId = '96400000-0000-4000-8000-000000000501';
const usedPipe = '96400000-0000-4000-8000-000000000601';
const pipeItem = '96400000-0000-4000-8000-000000000701';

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
  projects: [],
  invoices: [],
  billing_steps: [
    {
      id: earlierStep,
      organization_id: ORGANIZATION_A,
      job_id: ownJob,
      project_id: null,
      number: 1,
      attempt_key: '96400000-0000-4000-8000-000000000100',
      created_by: CALLER_ID,
    },
  ],
});

const { saveRemainingBillingStep } = await import('@/lib/orders/billing-actions');
const { createInvoiceDraftFromStep } = await import('@/lib/invoices/billing-step-actions');

const position = (id: string, values: Record<string, unknown>) => ({
  id,
  unitLabel: 'm',
  decision: 'billable',
  exclusionReason: null,
  priceQuantity: 1,
  taxRateBasisPoints: 1900,
  costAmountCents: null,
  costPriceQuantity: null,
  ...values,
});
/** The ordered metres of pipe; a change of the order opens more. */
let orderedPipe = 12.5;
// The boiler and 12,5 m pipe ordered; step 1 billed 5 m of the pipe.
const steps: unknown[] = [
  {
    id: earlierStep,
    number: 1,
    correctsStepId: null,
    createdAt: '2026-12-02T08:00:00+00:00',
    createdBy: null,
    positions: [
      position('96400000-0000-4000-8000-000000000801', {
        sourceKind: 'auftragsumfang',
        sourceId: pipe,
        name: 'Kupferrohr 15 mm',
        quantity: '5.000',
        unit: 'meter',
        unitPriceCents: 1250,
        amountCents: 6250,
      }),
    ],
  },
];
const line = (id: string, values: Record<string, unknown>) => ({
  id,
  unitPriceCents: 1250,
  priceQuantity: 1,
  taxRateBasisPoints: 1900,
  excluded: '0',
  ...values,
});
const review = () => ({
  projectOrdered: false,
  orders: [
    {
      id: '96400000-0000-4000-8000-000000000101',
      offerId: '96400000-0000-4000-8000-000000000102',
      offerNumber: 'ANG-2026-021',
      lines: [
        line(boiler, {
          number: '1.1',
          name: 'Gas-Brennwerttherme 25 kW',
          quantity: '1.000',
          unit: 'piece',
          unitLabel: 'Stk.',
          unitPriceCents: 489000,
          billable: stepped(boiler),
        }),
        line(pipe, {
          number: '1.2',
          name: 'Kupferrohr 15 mm',
          quantity: orderedPipe.toFixed(3),
          unit: 'meter',
          unitLabel: 'm',
          billable: stepped(pipe),
        }),
      ],
    },
  ],
  changes: [],
  material: [],
  timeJobs: [],
  time: [],
  steps: structuredClone(steps),
});
const savedPositionsSchema = z.array(
  z
    .object({
      sourceId: z.string(),
      quantity: z.string(),
      unitPriceCents: z.number(),
      amountCents: z.number(),
    })
    .catchall(z.unknown()),
);
/** What the steps handed on of an order line, as the database sums it. */
function stepped(sourceId: string): string {
  const handed = z
    .array(z.object({ positions: savedPositionsSchema }))
    .parse(steps)
    .flatMap((step) => step.positions)
    .filter((candidate) => candidate.sourceId === sourceId)
    .reduce((sum, candidate) => sum + Number(candidate.quantity), 0);
  return handed.toFixed(3);
}

const positionId = (step: number, index: number) => `96400000-0000-4000-8000-0000000009${step}${index}`;

/** The step commits: the review shows it, and its key finds it again. */
function commitStep(attemptKey: string, savedPositions: unknown) {
  const positions = savedPositionsSchema.parse(savedPositions);
  const number = steps.length + 1;
  const id = number === 2 ? newStep : laterStep;
  steps.push({
    id,
    number,
    correctsStepId: null,
    createdAt: '2026-12-03T08:00:00+00:00',
    createdBy: null,
    positions: positions.map((saved, index) =>
      position(positionId(number, index), {
        sourceKind: 'auftragsumfang',
        sourceId: saved.sourceId,
        name: saved.sourceId === boiler ? 'Gas-Brennwerttherme 25 kW' : 'Kupferrohr 15 mm',
        quantity: saved.quantity,
        unit: saved.sourceId === boiler ? 'piece' : 'meter',
        unitPriceCents: saved.unitPriceCents,
        amountCents: saved.amountCents,
      }),
    ),
  });
  tableRows(world, 'billing_steps').push({
    id,
    organization_id: ORGANIZATION_A,
    job_id: ownJob,
    project_id: null,
    number,
    attempt_key: attemptKey,
    created_by: CALLER_ID,
  });
  return { stepId: id, number };
}

let draftRefusal: string | null = null;
/** The positions a draft holds, as get_work_invoiced_billing_positions answers them. */
let held: unknown[] = [];
/** A first press of this key that commits while a retry reads the review. */
let committingFirstPress: string | null = null;
world.rpc = ({ name, args }) => {
  if (name === 'get_work_billing_position_corrections') return { data: [], error: null };
  if (name === 'get_billing_review') {
    if (committingFirstPress) {
      commitStep(committingFirstPress, [
        { sourceId: boiler, quantity: '1.000', unitPriceCents: 489000, amountCents: 489000 },
        { sourceId: pipe, quantity: '7.500', unitPriceCents: 1250, amountCents: 9375 },
      ]);
      committingFirstPress = null;
    }
    return args.p_organization_id === ORGANIZATION_A && args.p_work_id === ownJob
      ? { data: review(), error: null }
      : {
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
  }
  if (name === 'get_offer_price_condition') return { data: { condition: null }, error: null };
  if (name === 'read_inventory_item_prices_on_day') return { data: [], error: null };
  if (name === 'save_billing_step') {
    const saved = commitStep(z.string().parse(args.p_attempt_key), args.p_positions);
    return { data: { ...saved, replay: false }, error: null };
  }
  if (name === 'get_invoice_created_by_attempt') return { data: null, error: null };
  if (name === 'get_work_invoiced_billing_positions') return { data: held, error: null };
  if (name === 'create_invoice_from_billing_step')
    return draftRefusal
      ? { data: null, error: { code: 'P0001', message: draftRefusal } }
      : { data: draftId, error: null };
  return { data: null, error: { code: 'P0001', message: `unexpected_function_${name}` } };
};

const saveStep = (work: string, attemptKey: string) =>
  saveRemainingBillingStep({ work: { targetType: 'job', targetId: work }, attemptKey });
/** The press as the button runs it: the step, then E2c's draft of that step. */
async function press(work: string, stepAttemptKey: string, draftAttemptKey: string) {
  const step = await saveStep(work, stepAttemptKey);
  if (!step.success) return { step };
  return {
    step,
    draft: await createInvoiceDraftFromStep({
      stepId: step.stepId,
      kind: 'rechnung',
      attemptKey: draftAttemptKey,
    }),
  };
}
const calls = (name: string) => world.rpcCalls.filter((call) => call.name === name);
/** Forgets the steps the presses saved, so the next role starts from step 1 alone. */
function forgetNewSteps() {
  steps.splice(1);
  tableRows(world, 'billing_steps').splice(1);
}

// A field worker saves and drafts nothing; nothing reaches the database.
signInAs(world, 'employee');
await assertRefused(
  world,
  [['saveRemainingBillingStep', () => saveStep(ownJob, '96400000-0000-4000-8000-000000000110')]],
  { success: false, error: 'not_authorized' },
  'none',
);

for (const [index, role] of (['admin', 'buero'] as const).entries()) {
  signInAs(world, role);
  const stepKey = `96400000-0000-4000-8000-00000000011${index}`;
  const draftKey = `96400000-0000-4000-8000-00000000012${index}`;

  // Another organization's job: not found, and neither the save nor a draft is called.
  world.rpcCalls.length = 0;
  assert.deepEqual(await saveStep(foreignJob, '96400000-0000-4000-8000-000000000130'), {
    success: false,
    error: 'work_not_found',
  });
  assert.equal(calls('save_billing_step').length + calls('create_invoice_from_billing_step').length, 0);
  assert.ok(
    world.rpcCalls.every((call) => call.args.p_organization_id !== ORGANIZATION_B),
    `${role}: a call reached another organization`,
  );

  // The draft fails: the step of everything remaining stays.
  draftRefusal = 'client_archived';
  world.rpcCalls.length = 0;
  assert.deepEqual(await press(ownJob, stepKey, draftKey), {
    step: { success: true, stepId: newStep, number: 2, omittedTime: null },
    draft: { success: false, error: 'client_archived' },
  });
  const [save] = calls('save_billing_step');
  assert.deepEqual(save?.args, {
    p_actor_id: CALLER_ID,
    p_organization_id: ORGANIZATION_A,
    p_kind: 'job',
    p_work_id: ownJob,
    p_expected_steps: 1,
    p_attempt_key: stepKey,
    p_corrects_step_id: null,
    p_positions: [
      {
        sourceKind: 'auftragsumfang',
        sourceId: boiler,
        quantity: '1',
        decision: 'billable',
        reason: null,
        unitPriceCents: 489000,
        priceQuantity: 1,
        taxRateBasisPoints: 1900,
        amountCents: 489000,
        unitLabel: 'Stk.',
      },
      // 12,5 m ordered, 5 m billed in step 1: the 7,5 m that remain.
      {
        sourceKind: 'auftragsumfang',
        sourceId: pipe,
        quantity: '7.5',
        decision: 'billable',
        reason: null,
        unitPriceCents: 1250,
        priceQuantity: 1,
        taxRateBasisPoints: 1900,
        amountCents: 9375,
        unitLabel: 'm',
      },
    ],
  });
  assert.deepEqual(
    calls('create_invoice_from_billing_step').map((call) => [
      call.args.p_step_id,
      call.args.p_attempt_key,
      call.args.p_kind,
    ]),
    [[newStep, draftKey, 'rechnung']],
  );

  // The same press again: the step's key opens the saved step, no second step is saved, and the
  // draft is asked again under its own key.
  draftRefusal = null;
  world.rpcCalls.length = 0;
  assert.deepEqual(await press(ownJob, stepKey, draftKey), {
    step: { success: true, stepId: newStep, number: 2, omittedTime: null },
    draft: { success: true, invoiceId: draftId },
  });
  assert.equal(calls('save_billing_step').length, 0);
  assert.deepEqual(
    calls('create_invoice_from_billing_step').map((call) => [call.args.p_step_id, call.args.p_attempt_key]),
    [[newStep, draftKey]],
  );

  // The press after Back has new keys. While the draft exists it finds nothing remaining and saves and
  // drafts nothing; the step's own button is refused too, because the draft holds its positions.
  const nothingToBill = { step: { success: false, error: 'nothing_to_bill' } };
  const fromStep = (attemptKey: string) =>
    createInvoiceDraftFromStep({ stepId: newStep, kind: 'rechnung', attemptKey });
  held = [0, 1].map((index) => ({
    positionId: positionId(2, index),
    invoiceId: draftId,
    invoiceNumber: null,
    kind: 'rechnung',
    status: 'entwurf',
    submitted: false,
  }));
  world.rpcCalls.length = 0;
  const [backStepKey, backDraftKey] = [
    '96400000-0000-4000-8000-000000000140',
    '96400000-0000-4000-8000-000000000141',
  ];
  assert.deepEqual(await press(ownJob, backStepKey, backDraftKey), nothingToBill);
  assert.deepEqual(await fromStep(backDraftKey), { success: false, error: 'billing_position_invoiced' });
  assert.equal(calls('save_billing_step').length + calls('create_invoice_from_billing_step').length, 0);

  // The draft is deleted: its step stays, so the press still bills nothing twice, and the step's own
  // button drafts it again.
  held = [];
  assert.deepEqual(await press(ownJob, backStepKey, backDraftKey), nothingToBill);
  assert.equal(calls('save_billing_step').length + calls('create_invoice_from_billing_step').length, 0);
  assert.deepEqual(await fromStep(backDraftKey), { success: true, invoiceId: draftId });

  // The order grows by 2,5 m of pipe: the press bills these alone, on a step and a draft of their own.
  orderedPipe = 15;
  world.rpcCalls.length = 0;
  assert.deepEqual(await press(ownJob, backStepKey, '96400000-0000-4000-8000-000000000142'), {
    step: { success: true, stepId: laterStep, number: 3, omittedTime: null },
    draft: { success: true, invoiceId: draftId },
  });
  assert.deepEqual(
    calls('save_billing_step').map((call) =>
      savedPositionsSchema.parse(call.args.p_positions).map(({ sourceId, quantity }) => [sourceId, quantity]),
    ),
    [[[pipe, '2.5']]],
  );
  assert.deepEqual(
    calls('create_invoice_from_billing_step').map((call) => call.args.p_step_id),
    [laterStep],
  );
  orderedPipe = 12.5;

  // A step key of another work is no replay.
  assert.deepEqual(
    await saveRemainingBillingStep({
      work: { targetType: 'project', targetId: ownJob },
      attemptKey: stepKey,
    }),
    { success: false, error: 'invalid_input' },
  );
  forgetNewSteps();

  // A retry whose lookup misses the first press, which commits before the retry reads the review:
  // nothing remains then, and the retry answers the first step instead of nothing_to_bill.
  const raceKey = `96400000-0000-4000-8000-00000000016${index}`;
  committingFirstPress = raceKey;
  world.rpcCalls.length = 0;
  assert.deepEqual(await saveStep(ownJob, raceKey), {
    success: true,
    stepId: newStep,
    number: 2,
    omittedTime: null,
  });
  assert.equal(calls('save_billing_step').length, 0);
  forgetNewSteps();
}

// Used material without a sale price: the review page asks for one, so no step is saved.
signInAs(world, 'admin');
world.tables.job_material_lines = [
  {
    id: usedPipe,
    organization_id: ORGANIZATION_A,
    job_id: ownJob,
    project_id: null,
    item_id: pipeItem,
    status: 'planned',
    planned_quantity: 2,
    taken_quantity: 2,
    used_quantity: 2,
    returned_quantity: 0,
    is_unplanned: true,
    created_at: '2026-12-01T08:00:00+00:00',
  },
];
world.tables.inventory_items = [
  { id: pipeItem, organization_id: ORGANIZATION_A, name: 'Kupferrohr 15 mm', unit: 'meter' },
];
world.tables.job_material_use_events = [
  {
    id: '96400000-0000-4000-8000-000000000611',
    organization_id: ORGANIZATION_A,
    job_id: ownJob,
    project_id: null,
    job_material_line_id: usedPipe,
    item_id: pipeItem,
    unit: 'meter',
    quantity: 2,
    cost_amount_cents: 800,
    cost_price_quantity: 1,
    corrects_event_id: null,
    note: null,
    actor_id: CALLER_ID,
    created_at: '2026-12-01T09:00:00+00:00',
  },
];
world.rpcCalls.length = 0;
assert.deepEqual(await saveStep(ownJob, '96400000-0000-4000-8000-000000000150'), {
  success: false,
  error: 'billing_price_missing',
});
assert.equal(calls('save_billing_step').length, 0);
