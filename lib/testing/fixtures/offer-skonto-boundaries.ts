// „Skonto für Anzahlung“ over the in-memory database: a field worker neither
// saves an offer's tiers nor reads a work's Skonto terms; the header save
// carries the caller's organization and person with the tiers, another
// organization's offer is refused by the one function it calls; the reader
// asks for the work in the caller's organization only, answers another
// organization's work as no work, and never answers tiers it cannot trust.
// supabase/tests/offer_skonto_tiers.sql proves the functions' shape check, freeze, grants and history.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { CALLER_ID, ORGANIZATION_A, installActionWorld, signInAs } from './action-boundary-world';
import { assertRefused, refuseForeignIds } from './operations-boundary-refusals';

const ownOfferId = '96760000-0000-4000-8000-000000000101';
const foreignOfferId = '96760000-0000-4000-8000-000000000109';
const ownJob = '96760000-0000-4000-8000-000000000201';
const foreignJob = '96760000-0000-4000-8000-000000000209';
const willert = [
  { prepaymentShareBasisPoints: 2000, skontoBasisPoints: 200 },
  { prepaymentShareBasisPoints: 5000, skontoBasisPoints: 500 },
];

const world = installActionWorld({});
mock.module('next/cache', () => ({ updateTag: () => {}, revalidatePath: () => {}, revalidateTag: () => {} }));

const { updateOffer } = await import('@/lib/offers/actions');
const { readWorkSkontoTerms } = await import('@/lib/offers/skonto-terms');

const header = {
  offerId: ownOfferId,
  expectedVersion: 1,
  attemptKey: '96760000-0000-4000-8000-000000000301',
  title: 'Austausch Gastherme',
  siteId: null,
  contactId: null,
  recipientClientId: null,
  validUntil: '2026-12-31',
  openingText: '',
  closingText: '',
  ownerUserId: CALLER_ID,
  skontoTiers: willert,
};
const jobTarget = { targetType: 'job', targetId: ownJob } as const;
const notAuthorized = { success: false, error: 'not_authorized' };

// A field worker saves no tiers and reads no work's terms; nothing reaches the database.
signInAs(world, 'employee');
await assertRefused(
  world,
  [
    ['updateOffer with tiers', () => updateOffer(header)],
    ['readWorkSkontoTerms', () => readWorkSkontoTerms(jobTarget)],
  ],
  notAuthorized,
  'none',
);

for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);

  // Tiers out of order, a share twice or a Skonto above 100 % never reach the database.
  await assertRefused(
    world,
    [
      ['tiers out of order', () => updateOffer({ ...header, skontoTiers: willert.toReversed() })],
      [
        'a share twice',
        () =>
          updateOffer({
            ...header,
            skontoTiers: [
              { prepaymentShareBasisPoints: 2000, skontoBasisPoints: 200 },
              { prepaymentShareBasisPoints: 2000, skontoBasisPoints: 300 },
            ],
          }),
      ],
      [
        'a Skonto above 100 %',
        () =>
          updateOffer({
            ...header,
            skontoTiers: [{ prepaymentShareBasisPoints: 2000, skontoBasisPoints: 10_001 }],
          }),
      ],
      ['a bad work id', () => readWorkSkontoTerms({ targetType: 'job', targetId: 'not-a-uuid' })],
    ],
    { success: false, error: 'invalid_input' },
    'none',
  );

  // Another organization's offer is refused by the one call; the own offer saves its tiers as the caller.
  const saved = { version: 2, updatedAt: '2026-12-03T08:00:00.123456+00:00' };
  refuseForeignIds(world, new Map([[foreignOfferId, 'offer_not_found']]), saved);
  await assertRefused(
    world,
    [['updateOffer of a foreign offer', () => updateOffer({ ...header, offerId: foreignOfferId })]],
    { success: false, error: 'offer_not_found' },
    'one-call',
  );
  world.rpcCalls.length = 0;
  assert.deepEqual(await updateOffer(header), { success: true, offerId: ownOfferId, ...saved });
  assert.deepEqual(
    world.rpcCalls.map((call) => [
      call.name,
      call.args.p_organization_id,
      call.args.p_actor_id,
      call.args.p_skonto_tiers,
    ]),
    [['update_offer', ORGANIZATION_A, CALLER_ID, willert]],
  );

  // The reader asks in the caller's organization only: another organization's job is no work there.
  const answers = new Map<string, unknown>([
    [ownJob, { orders: [{ orderId: ownOfferId, offerNumber: 'ANG-2026-014', revision: 2, tiers: willert }] }],
    [foreignJob, null],
  ]);
  world.rpc = ({ name, args }) =>
    name === 'get_work_skonto_terms' && args.p_organization_id === ORGANIZATION_A
      ? { data: structuredClone(answers.get(String(args.p_work_id)) ?? null), error: null }
      : { data: null, error: { code: 'P0001', message: `unexpected_function_${name}` } };
  world.rpcCalls.length = 0;
  assert.deepEqual(await readWorkSkontoTerms(jobTarget), {
    success: true,
    tiers: willert,
    source: 'angebot',
  });
  assert.deepEqual(await readWorkSkontoTerms({ targetType: 'job', targetId: foreignJob }), {
    success: false,
    error: 'work_not_found',
  });
  assert.deepEqual(
    world.rpcCalls.map((call) => [
      call.name,
      call.args.p_organization_id,
      call.args.p_kind,
      call.args.p_work_id,
    ]),
    [
      ['get_work_skonto_terms', ORGANIZATION_A, 'job', ownJob],
      ['get_work_skonto_terms', ORGANIZATION_A, 'job', foreignJob],
    ],
  );

  // Work without an order has no terms; orders that agreed different tiers are a conflict, never a pick.
  const order = (tiers: unknown) => ({
    orderId: ownOfferId,
    offerNumber: 'ANG-2026-014',
    revision: 1,
    tiers,
  });
  answers.set(ownJob, { orders: [] });
  assert.deepEqual(await readWorkSkontoTerms(jobTarget), { success: true, tiers: [], source: null });
  answers.set(ownJob, { orders: [order([]), order([])] });
  assert.deepEqual(await readWorkSkontoTerms(jobTarget), { success: true, tiers: [], source: 'angebot' });
  answers.set(ownJob, { orders: [order(willert), order([])] });
  assert.deepEqual(await readWorkSkontoTerms(jobTarget), { success: false, error: 'skonto_terms_conflict' });

  // Tiers of another shape, or a failed read, are a load failure, never terms.
  answers.set(ownJob, { orders: [order(willert.toReversed())] });
  assert.deepEqual(await readWorkSkontoTerms(jobTarget), { success: false, error: 'load_failed' });
  world.rpc = () => ({ data: null, error: { code: '08006', message: 'connection_failure' } });
  assert.deepEqual(await readWorkSkontoTerms(jobTarget), { success: false, error: 'load_failed' });
}
