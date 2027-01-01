// „Skonto für Anzahlung“ over the in-memory database: a field worker neither
// saves an offer's tiers nor reads a work's Skonto terms; the header save
// carries the caller's organization and person with the tiers, another
// organization's offer is refused by the one function it calls; the reader
// asks for the work in the caller's organization only, answers another
// organization's work as no work, takes an order's tiers before an
// Abrechnungsgrundlage's, and never answers tiers it cannot trust. The sent
// offer's page hands its Annahme the tiers the newest revision froze.
// supabase/tests/offer_skonto_tiers.sql proves the functions' shape check, freeze, grants and history.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { isValidElement, type ComponentProps, type ReactElement } from 'react';
import { renderToReadableStream } from 'react-dom/server';
import { CALLER_ID, ORGANIZATION_A, signInAs } from './action-boundary-world';
import { assertRefused, refuseForeignIds } from './operations-boundary-refusals';
import { field, installPageWorld, renderTree } from './page-render';

const ownOfferId = '96760000-0000-4000-8000-000000000101';
const foreignOfferId = '96760000-0000-4000-8000-000000000109';
const ownJob = '96760000-0000-4000-8000-000000000201';
const foreignJob = '96760000-0000-4000-8000-000000000209';
const willert = [
  { prepaymentShareBasisPoints: 2000, skontoBasisPoints: 200 },
  { prepaymentShareBasisPoints: 5000, skontoBasisPoints: 500 },
];

const world = await installPageWorld({});
mock.module('next/cache', () => ({ updateTag: () => {}, revalidatePath: () => {}, revalidateTag: () => {} }));

const { updateOffer } = await import('@/lib/offers/actions');
const { readWorkSkontoTerms } = await import('@/lib/offers/reads');
const { readSentRevision } = await import('@/lib/offers/decision-reads');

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
  const [ticked] = willert;
  assert.ok(ticked);
  const answers = new Map<string, unknown>([
    [ownJob, { orders: [{ tiers: willert, chosenTier: null }], chargingBasis: null }],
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
    chosenTier: null,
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

  // Work without an order or an Abrechnungsgrundlage has no terms; orders that agreed different tiers
  // are a conflict, never a pick.
  const order = (tiers: unknown, chosenTier: unknown = null) => ({ tiers, chosenTier });
  answers.set(ownJob, { orders: [], chargingBasis: null });
  assert.deepEqual(await readWorkSkontoTerms(jobTarget), {
    success: true,
    tiers: [],
    source: null,
    chosenTier: null,
  });
  // An order without tiers: its revision had none, or the customer ticked none (20271211140000).
  answers.set(ownJob, { orders: [order([]), order([])], chargingBasis: null });
  assert.deepEqual(await readWorkSkontoTerms(jobTarget), {
    success: true,
    tiers: [],
    source: 'angebot',
    chosenTier: null,
  });
  answers.set(ownJob, { orders: [order(willert), order([])], chargingBasis: null });
  assert.deepEqual(await readWorkSkontoTerms(jobTarget), { success: false, error: 'skonto_terms_conflict' });

  // The ticked tier comes back as chosen, apart from a revision that offered that tier alone; orders
  // that ticked different tiers are a conflict, and orders that did not all tick one chose none.
  answers.set(ownJob, { orders: [order([ticked], ticked), order([ticked], ticked)], chargingBasis: null });
  assert.deepEqual(await readWorkSkontoTerms(jobTarget), {
    success: true,
    tiers: [ticked],
    source: 'angebot',
    chosenTier: ticked,
  });
  answers.set(ownJob, { orders: [order([ticked])], chargingBasis: null });
  assert.deepEqual(await readWorkSkontoTerms(jobTarget), {
    success: true,
    tiers: [ticked],
    source: 'angebot',
    chosenTier: null,
  });
  answers.set(ownJob, { orders: [order([ticked], ticked), order([ticked])], chargingBasis: null });
  assert.deepEqual(await readWorkSkontoTerms(jobTarget), {
    success: true,
    tiers: [ticked],
    source: 'angebot',
    chosenTier: null,
  });
  answers.set(ownJob, {
    orders: willert.map((tier) => order([tier], tier)),
    chargingBasis: null,
  });
  assert.deepEqual(await readWorkSkontoTerms(jobTarget), { success: false, error: 'skonto_terms_conflict' });

  // Work without an order answers its Abrechnungsgrundlage's newest tiers, none included, and no
  // ticked tier; an order's tiers come first.
  answers.set(ownJob, { orders: [], chargingBasis: { tiers: willert } });
  assert.deepEqual(await readWorkSkontoTerms(jobTarget), {
    success: true,
    tiers: willert,
    source: 'abrechnungsgrundlage',
    chosenTier: null,
  });
  answers.set(ownJob, { orders: [], chargingBasis: { tiers: [] } });
  assert.deepEqual(await readWorkSkontoTerms(jobTarget), {
    success: true,
    tiers: [],
    source: 'abrechnungsgrundlage',
    chosenTier: null,
  });
  answers.set(ownJob, { orders: [order([])], chargingBasis: { tiers: willert } });
  assert.deepEqual(await readWorkSkontoTerms(jobTarget), {
    success: true,
    tiers: [],
    source: 'angebot',
    chosenTier: null,
  });

  // Tiers of another shape, or a failed read, are a load failure, never terms.
  answers.set(ownJob, { orders: [order(willert.toReversed())], chargingBasis: null });
  assert.deepEqual(await readWorkSkontoTerms(jobTarget), { success: false, error: 'load_failed' });
  answers.set(ownJob, { orders: [], chargingBasis: { tiers: willert.toReversed() } });
  assert.deepEqual(await readWorkSkontoTerms(jobTarget), { success: false, error: 'load_failed' });
  answers.set(ownJob, {
    orders: [order([ticked], { ...ticked, skontoBasisPoints: 'zwei' })],
    chargingBasis: null,
  });
  assert.deepEqual(await readWorkSkontoTerms(jobTarget), { success: false, error: 'load_failed' });
  // An order that names no chosenTier, as a stub written before it, chose none and keeps its terms.
  answers.set(ownJob, { orders: [{ tiers: [ticked] }], chargingBasis: null });
  assert.deepEqual(await readWorkSkontoTerms(jobTarget), {
    success: true,
    tiers: [ticked],
    source: 'angebot',
    chosenTier: null,
  });
  world.rpc = () => ({ data: null, error: { code: '08006', message: 'connection_failure' } });
  assert.deepEqual(await readWorkSkontoTerms(jobTarget), { success: false, error: 'load_failed' });
}

// The Annahme asks for a tier only when the offer's page hands it the tiers the newest sent revision froze.
const revisionContent = (title: string) => [
  { number: '1', title, netCents: 0, positions: [{ kind: 'text', name: title, description: '' }] },
];
const revisionRow = { organization_id: ORGANIZATION_A, offer_id: ownOfferId };
world.tables.offer_revisions = [
  { ...revisionRow, revision: 1, content: revisionContent('Erste Fassung'), skonto_tiers: [] },
  { ...revisionRow, revision: 2, content: revisionContent('Zweite Fassung'), skonto_tiers: willert },
];
assert.deepEqual(await readSentRevision(ORGANIZATION_A, ownOfferId, 1), {
  content: revisionContent('Erste Fassung'),
  skontoTiers: [],
});
const customer = { id: '96760000-0000-4000-8000-000000000401', name: 'Erika Musterfrau' };
const sentRevision = (revision: number) => ({
  revision,
  sentOn: '2026-12-01',
  channel: 'email',
  validUntil: '2026-12-31',
  grossCents: 0,
  recipientName: customer.name,
  documentId: '96760000-0000-4000-8000-000000000402',
  sentBy: null,
});
world.rpc = ({ name }) => ({
  data:
    name === 'get_offer_with_revisions'
      ? {
          offer: {
            costs: [],
            priceSources: [],
            packageSources: [],
            offer: {
              id: ownOfferId,
              offerNumber: 'ANG-2026-1',
              title: 'Austausch Gastherme',
              status: 'gesendet',
              version: 2,
              contentVersion: 2,
              validUntil: '2026-12-31',
              openingText: '',
              closingText: '',
              skontoTiers: [],
              client: customer,
              site: null,
              contact: null,
              recipient: { ...customer, address: null, isDefault: true },
              owner: null,
              work: null,
              sections: [],
            },
          },
          revisions: [sentRevision(2), sentRevision(1)],
          decisions: { acceptances: [], closing: null },
        }
      : null,
  error: null,
});
signInAs(world, 'buero');
const controls = { ...(await import('@/components/angebote/offer-step-controls')) };
type AcceptanceStep = ComponentProps<typeof controls.OfferAcceptanceStep>;
const acceptances: AcceptanceStep['sent'][] = [];
mock.module('@/components/angebote/offer-step-controls', () => ({
  ...controls,
  OfferAcceptanceStep: ({ sent }: AcceptanceStep) => {
    acceptances.push(sent);
    return null;
  },
}));
const { default: OfferPage } = await import('@/app/(app)/angebote/[offerId]/page');
const { OfferRecord } = await import('@/components/angebote/offer-record');
const page = await renderTree(() => OfferPage({ params: Promise.resolve({ offerId: ownOfferId }) }));
const record = page.find(
  (element): element is ReactElement<ComponentProps<typeof OfferRecord>> => element.type === OfferRecord,
);
assert.ok(record);
const next = field(OfferRecord(record.props), 'props', 'state', 'next', 'region');
assert.ok(isValidElement(next));
await (
  await renderToReadableStream(next)
).allReady;
assert.deepEqual(acceptances, [
  { content: revisionContent('Zweite Fassung'), skontoTiers: willert, organizationId: ORGANIZATION_A },
]);
