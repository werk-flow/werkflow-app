// The Abrechnungsgrundlage's action and read over the in-memory database: a
// field worker, the assigned one and the project lead included, records and
// reads nothing, the work's Skonto terms included, and never reaches the
// database; another organization's work is refused by the
// one database function call, which carries the caller's own organization and
// person; „nach Aufwand“ sends the rates resolved from the day's inputs; the
// „Skonto für Anzahlung“ tiers go with every version.
// supabase/tests/work_charging_bases.sql and work_charging_basis_skonto_tiers.sql prove the
// functions' refusals, grants and history.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { CALLER_ID, ORGANIZATION_A, installActionWorld, signInAs } from './action-boundary-world';
import { assertRefused, refuseForeignIds } from './operations-boundary-refusals';

const ownJob = '95300000-0000-4000-8000-000000000201';
const ledProject = '95300000-0000-4000-8000-000000000202';
const foreignJob = '95300000-0000-4000-8000-000000000209';
const conditionId = '95300000-0000-4000-8000-000000000301';
const monteur = '95300000-0000-4000-8000-000000000401';
const anfahrt = '95300000-0000-4000-8000-000000000402';
const priceVersion = (n: number) => `95300000-0000-4000-8000-00000000050${n}`;
const skontoTiers = [
  { prepaymentShareBasisPoints: 2000, skontoBasisPoints: 200 },
  { prepaymentShareBasisPoints: 5000, skontoBasisPoints: 500 },
];

const world = installActionWorld({
  jobs: [
    { id: ownJob, organization_id: ORGANIZATION_A, project_id: null, job_number: 'AUF-1', title: 'Heizung' },
  ],
  // The caller works on the job: an assignment grants no office read.
  job_assignments: [
    { id: crypto.randomUUID(), organization_id: ORGANIZATION_A, job_id: ownJob, user_id: CALLER_ID },
  ],
});
mock.module('next/cache', () => ({ updateTag: () => {}, revalidatePath: () => {}, revalidateTag: () => {} }));

const { recordWorkChargingBasis } = await import('@/lib/orders/charging-basis-actions');
const { readWorkChargingBases } = await import('@/lib/orders/charging-basis-reads');
const { readWorkSkontoTerms } = await import('@/lib/offers/reads');

const festpreis = (workId: string) => ({
  target: { targetType: 'job' as const, targetId: workId },
  expectedVersion: 0,
  attemptKey: '96300000-0000-4000-8000-000000000101',
  reason: '',
  orderedByName: 'Erika Musterfrau',
  orderedOn: '2026-07-15',
  orderChannel: 'telefon' as const,
  note: '',
  basis: { kind: 'festpreis' as const, fixedPriceCents: 48000, fixedPriceText: 'Spülkasten tauschen' },
  skontoTiers,
});
const nachAufwand = (workId: string) => ({ ...festpreis(workId), basis: { kind: 'nach_aufwand' as const } });
const recorded = {
  basisId: '95300000-0000-4000-8000-000000000601',
  version: 1,
  workId: ownJob,
  updatedAt: '2026-07-15T08:00:00.123456+00:00',
};

// A field worker, assigned to the job and leading the project, records and reads nothing, the
// work's Skonto terms included; nothing reaches the database, so the lead rule is never asked.
signInAs(world, 'employee');
world.rpc = ({ name }) =>
  name === 'read_work_lead_scope'
    ? { data: { projectIds: [ledProject], jobIds: [ownJob] }, error: null }
    : { data: null, error: { code: 'P0001', message: `unexpected_function_${name}` } };
const ledProjectTarget = { targetType: 'project' as const, targetId: ledProject };
await assertRefused(
  world,
  [
    ['recordWorkChargingBasis festpreis', () => recordWorkChargingBasis(festpreis(ownJob))],
    ['recordWorkChargingBasis nach Aufwand', () => recordWorkChargingBasis(nachAufwand(ownJob))],
    [
      'recordWorkChargingBasis of the led project',
      () => recordWorkChargingBasis({ ...festpreis(ownJob), target: ledProjectTarget }),
    ],
    ['readWorkChargingBases', () => readWorkChargingBases({ targetType: 'job', targetId: ownJob })],
    ['readWorkChargingBases of the led project', () => readWorkChargingBases(ledProjectTarget)],
    ['readWorkSkontoTerms', () => readWorkSkontoTerms({ targetType: 'job', targetId: ownJob })],
    ['readWorkSkontoTerms of the led project', () => readWorkSkontoTerms(ledProjectTarget)],
  ],
  { success: false, error: 'not_authorized' },
  'none',
);

signInAs(world, 'buero');
await assertRefused(
  world,
  [
    [
      'a version outside the RPC integer range',
      () =>
        recordWorkChargingBasis({
          ...nachAufwand(ownJob),
          expectedVersion: 2147483648,
          reason: 'Change',
        }),
    ],
  ],
  { success: false, error: 'invalid_input' },
  'none',
);

for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  // Another organization's job: the one write call refuses it; its inputs read finds no such work.
  refuseForeignIds(world, new Map([[foreignJob, 'work_not_found']]), recorded);
  await assertRefused(
    world,
    [['a foreign job’s Festpreis', () => recordWorkChargingBasis(festpreis(foreignJob))]],
    { success: false, error: 'work_not_found' },
    'one-call',
  );
  world.rpc = ({ name, args }) =>
    name === 'get_work_charging_inputs' && args.p_work_id === foreignJob
      ? { data: null, error: null }
      : { data: null, error: { code: 'P0001', message: `unexpected_function_${name}` } };
  await assertRefused(
    world,
    [['a foreign job nach Aufwand', () => recordWorkChargingBasis(nachAufwand(foreignJob))]],
    { success: false, error: 'work_not_found' },
    'one-call',
  );
  world.rpcCalls.length = 0;
  refuseForeignIds(world, new Map([[foreignJob, 'work_not_found']]), recorded);
  assert.deepEqual(await recordWorkChargingBasis(festpreis(ownJob)), { success: true, ...recorded });
  assert.deepEqual(
    world.rpcCalls.map((call) => [
      call.name,
      call.args.p_organization_id,
      call.args.p_actor_id,
      call.args.p_kind,
      call.args.p_skonto_tiers,
    ]),
    [['record_work_charging_basis', ORGANIZATION_A, CALLER_ID, 'festpreis', skontoTiers]],
  );
}

// „Nach Aufwand“: the action reads the day's inputs of the caller's organization and sends the
// rates as the customer's condition prices them.
const inputs = {
  condition: {
    id: conditionId,
    version: 2,
    validFrom: '2026-03-01',
    materialDiscountTenths: 100,
    arbeitDiscountTenths: 50,
    anfahrtDiscountTenths: 0,
  },
  leistungen: [
    {
      id: anfahrt,
      kind: 'anfahrt',
      number: 'L-3',
      name: 'Anfahrt Zone 1',
      unit: 'flat_rate',
      taxRateBasisPoints: 1900,
      priceVersionId: priceVersion(2),
      listPriceCents: 4500,
      ownPriceCents: 3900,
    },
    {
      id: monteur,
      kind: 'arbeit',
      number: 'L-1',
      name: 'Monteurstunde',
      unit: 'hour',
      taxRateBasisPoints: 1900,
      priceVersionId: priceVersion(1),
      listPriceCents: 7200,
      ownPriceCents: null,
    },
  ],
};
world.rpcCalls.length = 0;
world.rpc = ({ name }) =>
  name === 'get_work_charging_inputs'
    ? { data: structuredClone(inputs), error: null }
    : { data: recorded, error: null };
assert.deepEqual(await recordWorkChargingBasis(nachAufwand(ownJob)), { success: true, ...recorded });
assert.deepEqual(world.rpcCalls[0], {
  name: 'get_work_charging_inputs',
  args: { p_organization_id: ORGANIZATION_A, p_kind: 'job', p_work_id: ownJob, p_on_date: '2026-07-15' },
});
const write = world.rpcCalls[1]?.args;
assert.equal(write?.p_organization_id, ORGANIZATION_A);
assert.equal(write.p_actor_id, CALLER_ID);
assert.equal(write.p_fixed_price_cents, undefined);
assert.deepEqual(write.p_pricing, {
  condition: { id: conditionId, version: 2, validFrom: '2026-03-01' },
  materialDiscountTenths: 100,
  rates: [
    {
      leistungId: anfahrt,
      kind: 'anfahrt',
      number: 'L-3',
      name: 'Anfahrt Zone 1',
      unit: 'flat_rate',
      unitLabel: 'psch',
      taxRateBasisPoints: 1900,
      priceVersionId: priceVersion(2),
      listPriceCents: 4500,
      priceCents: 3900,
      source: 'kundenkondition',
    },
    {
      leistungId: monteur,
      kind: 'arbeit',
      number: 'L-1',
      name: 'Monteurstunde',
      unit: 'hour',
      unitLabel: 'Std',
      taxRateBasisPoints: 1900,
      priceVersionId: priceVersion(1),
      listPriceCents: 7200,
      priceCents: 6840,
      source: 'kundenkondition',
    },
  ],
});

// A change without reason, a bad id or a missing ordering person never reaches the database.
await assertRefused(
  world,
  [
    ['a change without reason', () => recordWorkChargingBasis({ ...festpreis(ownJob), expectedVersion: 1 })],
    [
      'a bad work id',
      () => recordWorkChargingBasis({ ...festpreis(ownJob), target: { targetType: 'job', targetId: 'x' } }),
    ],
    ['no ordering person', () => recordWorkChargingBasis({ ...festpreis(ownJob), orderedByName: ' ' })],
    [
      'tiers out of order',
      () => recordWorkChargingBasis({ ...festpreis(ownJob), skontoTiers: skontoTiers.toReversed() }),
    ],
    [
      'a share of 0 %',
      () =>
        recordWorkChargingBasis({
          ...festpreis(ownJob),
          skontoTiers: [{ prepaymentShareBasisPoints: 0, skontoBasisPoints: 200 }],
        }),
    ],
  ],
  { success: false, error: 'invalid_input' },
  'none',
);

// The office's read names the caller's organization and the work, and maps who recorded each version.
const version = {
  id: recorded.basisId,
  version: 1,
  reason: null,
  kind: 'festpreis',
  fixedPriceCents: 48000,
  fixedPriceText: 'Spülkasten tauschen',
  pricing: null,
  skontoTiers,
  orderedByName: 'Erika Musterfrau',
  orderedOn: '2026-07-15',
  orderChannel: 'telefon',
  note: '',
  recordedAt: '2026-07-15T08:00:00.123456+00:00',
  recordedBy: { firstName: 'Max', lastName: 'Mustermann', email: 'max@example.test' },
};
world.rpcCalls.length = 0;
world.rpc = () => ({ data: [version], error: null });
assert.deepEqual(await readWorkChargingBases({ targetType: 'job', targetId: ownJob }), {
  success: true,
  versions: [
    {
      id: recorded.basisId,
      version: 1,
      reason: null,
      basis: { kind: 'festpreis', fixedPriceCents: 48000, fixedPriceText: 'Spülkasten tauschen' },
      skontoTiers,
      orderedByName: 'Erika Musterfrau',
      orderedOn: '2026-07-15',
      orderChannel: 'telefon',
      note: '',
      recordedAt: '2026-07-15T08:00:00.123456+00:00',
      recordedBy: 'Max Mustermann',
    },
  ],
});
assert.deepEqual(world.rpcCalls, [
  {
    name: 'get_work_charging_bases',
    args: { p_organization_id: ORGANIZATION_A, p_kind: 'job', p_work_id: ownJob },
  },
]);
// A malformed answer is a failed read, never an empty basis or tiers it cannot trust.
for (const malformed of [{ fixedPriceText: null }, { skontoTiers: skontoTiers.toReversed() }]) {
  world.rpc = () => ({ data: [{ ...version, ...malformed }], error: null });
  assert.deepEqual(await readWorkChargingBases({ targetType: 'job', targetId: ownJob }), {
    success: false,
    error: 'load_failed',
  });
}
