// The office's Nachtrag steps over the in-memory database: a field worker
// (who may lead the work) prices, releases, disputes, declines, writes a
// Nachtragsangebot or agrees „nach Aufwand“ for nothing and never reaches the database; another
// organization's Nachtrag is refused by the one database function the step
// calls, which carries the caller's own organization and person.
// supabase/tests/order_extras.sql and order_changes.sql prove the functions'
// refusals, the lead's review, the history and the price-free read.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { CALLER_ID, ORGANIZATION_A, installActionWorld, signInAs } from './action-boundary-world';
import type { OfficeExtraStepInput } from '@/lib/orders/extra-types';
import { assertRefused, refuseForeignIds } from './operations-boundary-refusals';

const ownExtra = '97100000-0000-4000-8000-000000000101';
const foreignExtra = '97100000-0000-4000-8000-000000000109';

const world = installActionWorld({});
mock.module('next/cache', () => ({ updateTag: () => {}, revalidatePath: () => {}, revalidateTag: () => {} }));
const { agreeOrderExtraTimeAndMaterial, createExtraOffer, decideOrderExtra } = await import(
  '@/lib/orders/extra-actions'
);

// Each press of the office's steps on a Nachtrag at version 2.
const step = (input: OfficeExtraStepInput) =>
  decideOrderExtra({ ...input, attemptKey: '97100000-0000-4000-8000-000000000201' });
const at = (extraId: string) => ({ extraId, expectedVersion: 2 });
const steps: readonly (readonly [string, OfficeExtraStepInput])[] = [
  ['priced', { ...at(ownExtra), step: 'priced', amountCents: 45000 }],
  ['agreed', { ...at(ownExtra), step: 'agreed', amountCents: 45000 }],
  ['released', { ...at(ownExtra), step: 'released' }],
  ['disputed', { ...at(ownExtra), step: 'disputed', reason: 'Kundin bestreitet den Umfang' }],
  ['declined', { ...at(ownExtra), step: 'declined', reason: 'Nicht beauftragt' }],
];

const offerFor = (extraId: string) =>
  createExtraOffer({ ...at(extraId), attemptKey: '97100000-0000-4000-8000-000000000202' });
const agreeFor = (extraId: string) =>
  agreeOrderExtraTimeAndMaterial({ ...at(extraId), attemptKey: '97100000-0000-4000-8000-000000000203' });

// A field worker sets no price, no release, no dispute and no decline, writes no Nachtragsangebot and
// agrees nothing „nach Aufwand“.
signInAs(world, 'employee');
await assertRefused(
  world,
  [
    ...steps.map(([name, input]) => [name, () => step(input)] as const),
    ['Nachtragsangebot', () => offerFor(ownExtra)] as const,
    ['nach Aufwand', () => agreeFor(ownExtra)] as const,
  ],
  { success: false, error: 'not_authorized' },
  'none',
);

for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  refuseForeignIds(world, new Map([[foreignExtra, 'order_extra_not_found']]), { version: 3, replay: false });
  await assertRefused(
    world,
    [['a foreign Nachtrag', () => step({ ...at(foreignExtra), step: 'released' })]],
    { success: false, error: 'order_extra_not_found' },
    'one-call',
  );
  world.rpcCalls.length = 0;
  assert.deepEqual(await step({ ...at(ownExtra), step: 'priced', amountCents: 45000 }), {
    success: true,
    version: 3,
  });
  assert.deepEqual(
    world.rpcCalls.map((call) => [
      call.name,
      call.args.p_organization_id,
      call.args.p_actor_id,
      call.args.p_amount_cents,
    ]),
    [['decide_order_extra', ORGANIZATION_A, CALLER_ID, 45000]],
  );
}

// A negative amount, a dispute without its reason and a bad id never reach the database.
await assertRefused(
  world,
  [
    ['negative amount', () => step({ ...at(ownExtra), step: 'priced', amountCents: -1 })],
    ['dispute without reason', () => step({ ...at(ownExtra), step: 'disputed', reason: ' ' })],
    ['bad id', () => step({ ...at('not-a-uuid'), step: 'released' })],
  ],
  { success: false, error: 'invalid_input' },
  'none',
);

// Admin and Büro: another organization's Nachtrag takes no Nachtragsangebot; the one call carries the
// caller's own organization and person.
const newOffer = '97100000-0000-4000-8000-000000000301';
for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  refuseForeignIds(world, new Map([[foreignExtra, 'order_extra_not_found']]), newOffer);
  await assertRefused(
    world,
    [['a foreign Nachtrag’s Nachtragsangebot', () => offerFor(foreignExtra)]],
    { success: false, error: 'order_extra_not_found' },
    'one-call',
  );
  world.rpcCalls.length = 0;
  assert.deepEqual(await offerFor(ownExtra), { success: true, offerId: newOffer });
  assert.deepEqual(await offerFor(ownExtra), { success: true, offerId: newOffer });
  assert.deepEqual(
    world.rpcCalls.map((call) => [
      call.name,
      call.args.p_organization_id,
      call.args.p_actor_id,
      call.args.p_extra_id,
      call.args.p_expected_version,
      call.args.p_attempt_key,
    ]),
    Array.from({ length: 2 }, () => [
      'create_extra_offer',
      ORGANIZATION_A,
      CALLER_ID,
      ownExtra,
      2,
      '97100000-0000-4000-8000-000000000202',
    ]),
  );
}
await assertRefused(
  world,
  [['a Nachtragsangebot for a bad id', () => offerFor('not-a-uuid')]],
  { success: false, error: 'invalid_input' },
  'none',
);

// Admin and Büro: another organization's Nachtrag reads no rates and agrees nothing; for their own the server
// resolves the rates of the day by K13's rule (Monteurstunde at the list price less the condition's 5 %) and
// the one write carries them with the caller's own organization and person.
const dayInputs = {
  condition: {
    id: '97100000-0000-4000-8000-000000000401',
    version: 1,
    validFrom: '2026-01-01',
    materialDiscountTenths: 100,
    arbeitDiscountTenths: 50,
    anfahrtDiscountTenths: 0,
  },
  leistungen: [
    {
      id: '97100000-0000-4000-8000-000000000402',
      kind: 'arbeit',
      number: 'L-1',
      name: 'Monteurstunde',
      unit: 'hour',
      taxRateBasisPoints: 1900,
      priceVersionId: '97100000-0000-4000-8000-000000000403',
      listPriceCents: 7200,
      ownPriceCents: null,
    },
  ],
};
for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  refuseForeignIds(world, new Map([[foreignExtra, 'order_extra_not_found']]));
  await assertRefused(
    world,
    [['a foreign Nachtrag „nach Aufwand“', () => agreeFor(foreignExtra)]],
    { success: false, error: 'order_extra_not_found' },
    'one-call',
  );
  world.rpcCalls.length = 0;
  world.rpc = ({ name }) =>
    name === 'get_order_extra_rate_inputs'
      ? { data: structuredClone(dayInputs), error: null }
      : { data: { version: 3, replay: false }, error: null };
  assert.deepEqual(await agreeFor(ownExtra), { success: true, version: 3 });
  assert.deepEqual(
    world.rpcCalls.map((call) => [
      call.name,
      call.args.p_organization_id,
      call.args.p_actor_id,
      call.args.p_extra_id,
      JSON.stringify(call.args.p_pricing),
    ]),
    [
      ['get_order_extra_rate_inputs', ORGANIZATION_A, undefined, ownExtra, undefined],
      [
        'agree_order_extra_time_and_material',
        ORGANIZATION_A,
        CALLER_ID,
        ownExtra,
        JSON.stringify({
          condition: { id: dayInputs.condition.id, version: 1, validFrom: '2026-01-01' },
          materialDiscountTenths: 100,
          rates: [
            {
              leistungId: '97100000-0000-4000-8000-000000000402',
              kind: 'arbeit',
              number: 'L-1',
              name: 'Monteurstunde',
              unit: 'hour',
              unitLabel: 'Std',
              taxRateBasisPoints: 1900,
              priceVersionId: '97100000-0000-4000-8000-000000000403',
              listPriceCents: 7200,
              priceCents: 6840,
              source: 'kundenkondition',
            },
          ],
        }),
      ],
    ],
  );
}
await assertRefused(
  world,
  [['„nach Aufwand“ for a bad id', () => agreeFor('not-a-uuid')]],
  { success: false, error: 'invalid_input' },
  'none',
);

// A lost answer is no refusal: the offer may exist, so the action says the outcome is unknown and the
// button keeps its key, which reopens that offer.
world.rpc = () => ({ data: null, error: { message: 'fetch failed' } });
assert.deepEqual(await offerFor(ownExtra), { success: false, error: 'save_outcome_unknown' });
