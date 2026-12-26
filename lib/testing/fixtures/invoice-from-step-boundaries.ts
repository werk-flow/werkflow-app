// A draft from a billing step and the billed reader over the in-memory
// database: a field worker creates and reads nothing; another organization's
// step is not found and never reaches the create; the create carries the
// caller's own organization and person, the step's free billable positions
// with their frozen values and the amounts of the invoice core, never a
// position another invoice of the role holds, and the number of steps it read;
// a Schlussrechnung the database refuses because a step was saved meanwhile
// reads as billing_changed; every answer with a draft, and no refusal,
// revalidates the review the press leaves; the billed reader lists issued
// invoices and drafts, and whether the work's own Schlussrechnung is issued, also
// one written by hand, which leaves a step only a plain Rechnung. supabase/tests/invoice_billing_positions.sql proves the
// function's refusals, grants and the issue guard.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
  tableRows,
} from './action-boundary-world';
import { assertRefused } from './operations-boundary-refusals';

const ownJob = '96200000-0000-4000-8000-000000000050';
const foreignJob = '96200000-0000-4000-8000-000000000059';
const ownStep = '96200000-0000-4000-8000-000000000070';
const secondStep = '96200000-0000-4000-8000-000000000071';
const foreignStep = '96200000-0000-4000-8000-000000000079';
const draftId = '96200000-0000-4000-8000-000000000090';
const issuedId = '96200000-0000-4000-8000-000000000091';
const attemptKey = '96200000-0000-4000-8000-000000000101';
const retryKey = '96200000-0000-4000-8000-000000000102';
const pipe = '96200000-0000-4000-8000-000000000080';
const seals = '96200000-0000-4000-8000-000000000081';
const excluded = '96200000-0000-4000-8000-000000000082';
const montage = '96200000-0000-4000-8000-000000000083';

const final = {
  id: '96200000-0000-4000-8000-000000000093',
  organization_id: ORGANIZATION_A,
  job_id: ownJob,
  project_id: null,
  kind: 'schlussrechnung',
  status: 'ausgestellt',
  cancels_invoice_id: null,
};

const world = installActionWorld({
  // None of these is the job's issued Schlussrechnung.
  invoices: [
    {
      ...final,
      id: '96200000-0000-4000-8000-000000000094',
      organization_id: ORGANIZATION_B,
      job_id: foreignJob,
    },
    { ...final, id: '96200000-0000-4000-8000-000000000095', job_id: '96200000-0000-4000-8000-000000000051' },
    { ...final, id: '96200000-0000-4000-8000-000000000096', kind: 'abschlagsrechnung' },
    { ...final, id: '96200000-0000-4000-8000-000000000097', status: 'entwurf' },
    { ...final, id: '96200000-0000-4000-8000-000000000098', status: 'storniert' },
    { ...final, id: '96200000-0000-4000-8000-000000000099', cancels_invoice_id: issuedId },
  ],
  jobs: [
    {
      id: ownJob,
      organization_id: ORGANIZATION_A,
      project_id: null,
      job_number: 'W-50',
      title: 'Heizung',
      job_project: null,
      client: null,
    },
    {
      id: foreignJob,
      organization_id: ORGANIZATION_B,
      project_id: null,
      job_number: 'W-59',
      title: 'Fremd',
      job_project: null,
      client: null,
    },
  ],
  projects: [],
  billing_steps: [
    { id: ownStep, organization_id: ORGANIZATION_A, job_id: ownJob, project_id: null },
    { id: secondStep, organization_id: ORGANIZATION_A, job_id: ownJob, project_id: null },
    { id: foreignStep, organization_id: ORGANIZATION_B, job_id: foreignJob, project_id: null },
  ],
});

const revalidated: string[] = [];
mock.module('next/cache', () => ({
  updateTag: () => {},
  revalidatePath: (path: string) => revalidated.push(path),
}));
/** The review pages revalidated since the last look. */
const revalidatedSince = () => revalidated.splice(0);
const reviewPath = `/auftraege/abrechnung/auftrag/${ownJob}`;

const { createInvoiceDraftFromStep } = await import('@/lib/invoices/billing-step-actions');
const { readInvoicedBillingPositions } = await import('@/lib/invoices/billing-position-reads');

const reviewed = (id: string, values: Record<string, unknown>) => ({
  id,
  sourceKind: 'auftragsumfang',
  sourceId: '96200000-0000-4000-8000-000000000301',
  unitLabel: 'm',
  decision: 'billable',
  exclusionReason: null,
  costAmountCents: null,
  costPriceQuantity: null,
  ...values,
});
// Step 1: 2,5 m pipe at 12,50 €, 150 seals at 12 € per 100 (7 %), 1 m pipe excluded; step 2: the Montage.
const steps = [
  {
    id: ownStep,
    number: 1,
    correctsStepId: null,
    createdAt: '2026-12-02T08:00:00+00:00',
    createdBy: null,
    positions: [
      reviewed(pipe, {
        name: 'Kupferrohr 15 mm',
        quantity: '2.500',
        unit: 'meter',
        unitPriceCents: 1250,
        priceQuantity: 1,
        taxRateBasisPoints: 1900,
        amountCents: 3125,
      }),
      reviewed(seals, {
        name: 'Dichtungen',
        quantity: '150.000',
        unit: 'piece',
        unitPriceCents: 1200,
        priceQuantity: 100,
        taxRateBasisPoints: 700,
        amountCents: 1800,
      }),
      reviewed(excluded, {
        name: 'Kupferrohr 15 mm',
        quantity: '1.000',
        unit: 'meter',
        unitPriceCents: 1250,
        priceQuantity: 1,
        taxRateBasisPoints: 1900,
        amountCents: 1250,
        decision: 'excluded',
        exclusionReason: 'Gewährleistung',
      }),
    ],
  },
  {
    id: secondStep,
    number: 2,
    correctsStepId: null,
    createdAt: '2026-12-02T09:00:00+00:00',
    createdBy: null,
    positions: [
      reviewed(montage, {
        name: 'Montagepauschale',
        quantity: '1.000',
        unit: 'flat_rate',
        unitPriceCents: 80000,
        priceQuantity: 1,
        taxRateBasisPoints: 1900,
        amountCents: 80000,
      }),
    ],
  },
];
// The seals on an issued Rechnung, the Montage on a draft Abschlagsrechnung.
const held = [
  {
    positionId: seals,
    invoiceId: issuedId,
    invoiceNumber: 'RE-2026-0007',
    kind: 'rechnung',
    status: 'ausgestellt',
    submitted: false,
  },
  {
    positionId: montage,
    invoiceId: draftId,
    invoiceNumber: null,
    kind: 'abschlagsrechnung',
    status: 'entwurf',
    submitted: false,
  },
];
world.rpc = ({ name, args }) => {
  if (name === 'get_work_billing_position_corrections') return { data: [], error: null };
  if (name === 'get_billing_review')
    return args.p_organization_id === ORGANIZATION_A && args.p_work_id === ownJob
      ? {
          data: {
            projectOrdered: false,
            orders: [],
            changes: [],
            material: [],
            timeJobs: [],
            time: [],
            steps: structuredClone(steps),
          },
          error: null,
        }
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
  if (name === 'get_work_invoiced_billing_positions')
    return {
      data:
        args.p_organization_id === ORGANIZATION_A && args.p_work_id === ownJob ? structuredClone(held) : [],
      error: null,
    };
  if (name === 'create_invoice_from_billing_step') return { data: draftId, error: null };
  // The press of retryKey by the caller of organization A already created its draft.
  if (name === 'get_invoice_created_by_attempt')
    return {
      data:
        args.p_organization_id === ORGANIZATION_A &&
        args.p_actor_id === CALLER_ID &&
        args.p_attempt_key === retryKey
          ? draftId
          : null,
      error: null,
    };
  return { data: null, error: { code: 'P0001', message: `unexpected_function_${name}` } };
};

const fromStep = (stepId: string, kind?: 'rechnung' | 'abschlagsrechnung' | 'schlussrechnung') =>
  createInvoiceDraftFromStep({ stepId, attemptKey, ...(kind ? { kind } : {}) });
const createCalls = () => world.rpcCalls.filter((call) => call.name === 'create_invoice_from_billing_step');

// A field worker creates and reads nothing; nothing reaches the database.
signInAs(world, 'employee');
await assertRefused(
  world,
  [
    ['createInvoiceDraftFromStep', () => fromStep(ownStep)],
    [
      'readInvoicedBillingPositions',
      () => readInvoicedBillingPositions({ targetType: 'job', targetId: ownJob }),
    ],
  ],
  { success: false, error: 'not_authorized' },
  'none',
);

for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  // Another organization's step is not found, and the create is never called.
  world.rpcCalls.length = 0;
  revalidatedSince();
  assert.deepEqual(await fromStep(foreignStep), { success: false, error: 'billing_step_not_found' });
  assert.deepEqual(await fromStep('not-a-step'), { success: false, error: 'invalid_input' });
  assert.equal(createCalls().length, 0, `${role}: a foreign step reached the create`);
  assert.deepEqual(revalidatedSince(), []);

  // A Rechnung from step 1: the pipe alone, since an issued Rechnung holds the seals; never the
  // excluded pipe; the caller, the frozen values and the core's amounts.
  world.rpcCalls.length = 0;
  assert.deepEqual(await fromStep(ownStep), { success: true, invoiceId: draftId });
  // Back from the draft shows the step on it.
  assert.deepEqual(revalidatedSince(), [reviewPath]);
  assert.deepEqual(
    createCalls().map((call) => call.args),
    [
      {
        p_actor_id: CALLER_ID,
        p_organization_id: ORGANIZATION_A,
        p_attempt_key: attemptKey,
        p_step_id: ownStep,
        p_expected_steps: 2,
        p_kind: 'rechnung',
        p_lines: [
          {
            name: 'Kupferrohr 15 mm',
            description: '',
            quantity: '2.500',
            unit: 'meter',
            unitPriceCents: 1250,
            priceQuantity: 1,
            taxRateBasisPoints: 1900,
            source: { kind: 'billing_position', id: pipe },
            taxCategory: 'S',
            netCents: 3125,
          },
        ],
        p_totals: { lineNetCents: 3125, taxCents: 594, grossCents: 3719 },
      },
    ],
  );

  // A Schlussrechnung takes every step's billable positions but those a plain Rechnung bills.
  world.rpcCalls.length = 0;
  assert.deepEqual(await fromStep(secondStep, 'schlussrechnung'), { success: true, invoiceId: draftId });
  const [schluss] = createCalls();
  // The issued Rechnung's seals are not deducted, so the Schlussrechnung leaves them; the draft
  // Abschlag's Montage it deducts.
  assert.deepEqual(schluss?.args.p_totals, { lineNetCents: 83125, taxCents: 15794, grossCents: 98919 });
  // It names the two steps it read, so the database refuses it when a third was saved meanwhile; the
  // office reads that refusal, not a failed save.
  assert.equal(schluss?.args.p_expected_steps, 2);
  // The step only names the work: through the other one the same draft is created.
  world.rpcCalls.length = 0;
  assert.deepEqual(await fromStep(ownStep, 'schlussrechnung'), { success: true, invoiceId: draftId });
  assert.deepEqual(
    createCalls().map((call) => call.args),
    [{ ...schluss?.args, p_step_id: ownStep }],
  );
  const answers = world.rpc;
  world.rpc = (call) =>
    call.name === 'create_invoice_from_billing_step'
      ? { data: null, error: { code: 'P0001', message: 'billing_changed' } }
      : answers(call);
  revalidatedSince();
  assert.deepEqual(await fromStep(secondStep, 'schlussrechnung'), {
    success: false,
    error: 'billing_changed',
  });
  assert.deepEqual(revalidatedSince(), []);
  world.rpc = answers;

  // A press repeated after a lost answer opens its draft before it reads the work's positions, which may have
  // changed since: its positions moved to another invoice meanwhile, so a new create would be refused.
  world.rpcCalls.length = 0;
  assert.deepEqual(await createInvoiceDraftFromStep({ stepId: secondStep, attemptKey: retryKey }), {
    success: true,
    invoiceId: draftId,
  });
  assert.deepEqual(
    world.rpcCalls.map((call) => call.name),
    ['get_invoice_created_by_attempt'],
  );
  assert.deepEqual(revalidatedSince(), [reviewPath]);

  // An overlapping retry: the first press commits after the retry's lookup, so the retry reads its own
  // draft as the Montage's holder; it looks again and opens that draft instead of refusing.
  let lookups = 0;
  const plainRpc = world.rpc;
  world.rpc = (call) =>
    call.name === 'get_invoice_created_by_attempt'
      ? { data: lookups++ === 0 ? null : draftId, error: null }
      : plainRpc(call);
  world.rpcCalls.length = 0;
  assert.deepEqual(await fromStep(secondStep), { success: true, invoiceId: draftId });
  assert.equal(createCalls().length, 0);
  assert.deepEqual(revalidatedSince(), [reviewPath]);
  world.rpc = plainRpc;

  // Step 2's Montage is held by a draft Abschlagsrechnung: no Rechnung takes it.
  world.rpcCalls.length = 0;
  assert.deepEqual(await fromStep(secondStep), { success: false, error: 'billing_position_invoiced' });
  assert.equal(createCalls().length, 0);

  // The job's Schlussrechnung is issued, written by hand, so it holds no position: a step drafts a
  // Rechnung, no Abschlags- or second Schlussrechnung.
  tableRows(world, 'invoices').push(final);
  world.rpcCalls.length = 0;
  for (const kind of ['abschlagsrechnung', 'schlussrechnung'] as const)
    assert.deepEqual(await fromStep(ownStep, kind), { success: false, error: 'invoice_final_issued' });
  assert.equal(createCalls().length, 0);
  assert.deepEqual(await readInvoicedBillingPositions({ targetType: 'job', targetId: ownJob }), {
    success: true,
    positions: held,
    finalIssued: true,
  });
  assert.deepEqual(await fromStep(ownStep), { success: true, invoiceId: draftId });
  revalidatedSince();
  tableRows(world, 'invoices').pop();

  // Issued between the two reads: only the positions it holds show it, and that is enough.
  world.rpc = (call) =>
    call.name === 'get_work_invoiced_billing_positions'
      ? {
          data: [
            {
              positionId: pipe,
              invoiceId: final.id,
              invoiceNumber: 'RE-2026-0008',
              kind: 'schlussrechnung',
              status: 'ausgestellt',
              submitted: false,
            },
          ],
          error: null,
        }
      : plainRpc(call);
  world.rpcCalls.length = 0;
  assert.deepEqual(await fromStep(secondStep, 'abschlagsrechnung'), {
    success: false,
    error: 'invoice_final_issued',
  });
  assert.equal(createCalls().length, 0);
  world.rpc = plainRpc;

  // Whether it is issued could not be read: neither the page nor a press goes on without it.
  world.failingTables.add('invoices');
  world.rpcCalls.length = 0;
  assert.deepEqual(await fromStep(ownStep), { success: false, error: 'load_failed' });
  assert.equal(createCalls().length, 0);
  assert.deepEqual(await readInvoicedBillingPositions({ targetType: 'job', targetId: ownJob }), {
    success: false,
    error: 'load_failed',
  });
  world.failingTables.delete('invoices');

  // The product caller nets corrections by exact position id, keeps the original price,
  // and refuses a failed correction read rather than drafting the uncorrected quantity.
  const beforeCorrections = world.rpc;
  world.rpc = (call) =>
    call.name === 'get_work_billing_position_corrections'
      ? {
          data: [
            {
              positionId: '96200000-0000-4000-8000-000000000088',
              correctsPositionId: pipe,
              quantity: '-0.875',
            },
          ],
          error: null,
        }
      : beforeCorrections(call);
  world.rpcCalls.length = 0;
  assert.deepEqual(await fromStep(ownStep), { success: true, invoiceId: draftId });
  assert.deepEqual(createCalls()[0]?.args.p_lines, [
    {
      name: 'Kupferrohr 15 mm',
      description: '',
      quantity: '1.625',
      unit: 'meter',
      unitPriceCents: 1250,
      priceQuantity: 1,
      taxRateBasisPoints: 1900,
      source: { kind: 'billing_position', id: pipe },
      taxCategory: 'S',
      netCents: 2031,
    },
  ]);
  assert.deepEqual(createCalls()[0]?.args.p_totals, { lineNetCents: 2031, taxCents: 386, grossCents: 2417 });
  world.rpc = (call) =>
    call.name === 'get_work_billing_position_corrections'
      ? { data: null, error: { code: '08006', message: 'connection_failed' } }
      : beforeCorrections(call);
  world.rpcCalls.length = 0;
  assert.deepEqual(await fromStep(ownStep), { success: false, error: 'load_failed' });
  assert.equal(createCalls().length, 0);
  world.rpc = beforeCorrections;

  // The step's invoices: the issued one and the draft, for the caller's organization only.
  world.rpcCalls.length = 0;
  assert.deepEqual(await readInvoicedBillingPositions({ targetType: 'job', targetId: ownJob }), {
    success: true,
    positions: held,
    finalIssued: false,
  });
  assert.ok(world.rpcCalls.every((call) => call.args.p_organization_id === ORGANIZATION_A));
  assert.deepEqual(await readInvoicedBillingPositions({ targetType: 'job', targetId: foreignJob }), {
    success: true,
    positions: [],
    finalIssued: false,
  });
}

signInAs(world, 'buero');
const fullHandBack = [
  {
    positionId: '96200000-0000-4000-8000-000000000088',
    correctsPositionId: pipe,
    quantity: '-2.500',
  },
  {
    positionId: '96200000-0000-4000-8000-000000000089',
    correctsPositionId: seals,
    quantity: '-150.000',
  },
];
const beforeHandBack = world.rpc;

// A fully handed-back step with no committed draft still cannot start one.
world.rpc = (call) =>
  call.name === 'get_work_billing_position_corrections'
    ? { data: fullHandBack, error: null }
    : beforeHandBack(call);
world.rpcCalls.length = 0;
assert.deepEqual(
  await fromStep(ownStep),
  { success: false, error: 'billing_step_not_billable' },
  'A full hand-back with no draft refuses to create one',
);
assert.equal(createCalls().length, 0);

// Hold the first press's response. Its draft commits after the retry's first lookup,
// just before the retry reads the correction that hands back the entire step.
const creating = Promise.withResolvers<void>();
const firstResponse = Promise.withResolvers<{ data: string; error: null }>();
let committedDraft: string | null = null;
let createStarted = false;
world.rpc = (call) => {
  if (call.name === 'create_invoice_from_billing_step' && !createStarted) {
    createStarted = true;
    creating.resolve();
    return firstResponse.promise;
  }
  if (call.name === 'get_work_billing_position_corrections' && createStarted) {
    committedDraft = draftId;
    return { data: fullHandBack, error: null };
  }
  if (call.name === 'get_invoice_created_by_attempt') {
    assert.deepEqual(call.args, {
      p_organization_id: ORGANIZATION_A,
      p_actor_id: CALLER_ID,
      p_attempt_key: attemptKey,
    });
    return { data: committedDraft, error: null };
  }
  return beforeHandBack(call);
};
world.rpcCalls.length = 0;
const firstPress = fromStep(ownStep);
await Promise.race([
  creating.promise,
  firstPress.then(() => assert.fail('The first press answered before reaching the create RPC')),
]);
const retry = await fromStep(ownStep);
firstResponse.resolve({ data: draftId, error: null });
assert.deepEqual(await firstPress, { success: true, invoiceId: draftId });
assert.deepEqual(
  retry,
  { success: true, invoiceId: draftId },
  'An overlapping retry after a full hand-back reopens the first draft',
);
assert.equal(createCalls().length, 1);
