// The real offer actions and pages over the in-memory database: a field
// worker is refused before any database access, another organization's
// customer, offer or recipient is refused by the one database function the
// action calls, the office's writes carry their own organization and actor,
// and the pages read only the caller's organization.
// supabase/tests/offers.sql and offer_sending.sql prove the functions' refusals, grants and history.
import assert from 'node:assert/strict';
import { isValidElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { mock } from 'bun:test';
import { CALLER_ID, ORGANIZATION_A, ORGANIZATION_B, signInAs } from './action-boundary-world';
import { assertRefused, refuseForeignIds } from './operations-boundary-refusals';
import { field, installPageWorld, refusal, renderTree } from './page-render';

const ownClientId = '94000000-0000-4000-8000-000000000001';
const foreignClientId = '94000000-0000-4000-8000-000000000009';
const ownOfferId = '95000000-0000-4000-8000-000000000001';
const foreignOfferId = '95000000-0000-4000-8000-000000000009';
const ownSiteId = '94000000-0000-4000-8000-000000000002';
// The Hausverwaltung the own Einsatzort records as its Rechnungsempfänger.
const sitePayerId = '94000000-0000-4000-8000-000000000003';

const world = await installPageWorld({ offers: [], offer_events: [] });
const revalidated: string[] = [];
mock.module('next/cache', () => ({
  updateTag: () => {},
  revalidatePath: (path: string) => revalidated.push(path),
  revalidateTag: () => {},
}));

const { createOffer, saveOfferContent, startOfferRevision, updateOffer } = await import(
  '@/lib/offers/actions'
);
const { default: OffersPage } = await import('@/app/(app)/angebote/(page)/page');
const { default: OfferPage } = await import('@/app/(app)/angebote/[offerId]/page');

const create = {
  attemptKey: '96000000-0000-4000-8000-000000000001',
  title: 'Austausch Gastherme',
  siteId: null,
  contactId: null,
};
// A field worker neither writes an offer nor opens a page of them.
signInAs(world, 'employee');
await assertRefused(
  world,
  [['createOffer', () => createOffer({ ...create, clientId: ownClientId })]],
  { success: false, error: 'not_authorized' },
  'none',
);
world.adminClientRequests = 0;
assert.equal(await refusal(() => OffersPage({ searchParams: Promise.resolve({}) })), 'redirect:/dashboard');
assert.equal(
  await refusal(() => OfferPage({ params: Promise.resolve({ offerId: ownOfferId }) })),
  'redirect:/dashboard',
);
assert.equal(world.adminClientRequests, 0, 'a refused page reached the database');

// Another organization's customer is refused by the one function call, with its code.
signInAs(world, 'buero');
refuseForeignIds(world, new Map([[foreignClientId, 'client_not_found']]), ownOfferId);
await assertRefused(
  world,
  [['createOffer foreign customer', () => createOffer({ ...create, clientId: foreignClientId })]],
  { success: false, error: 'client_not_found' },
  'one-call',
);

// A missing title or a bad id never reaches the database.
await assertRefused(
  world,
  [
    ['createOffer without title', () => createOffer({ ...create, title: '  ', clientId: ownClientId })],
    ['createOffer bad customer id', () => createOffer({ ...create, clientId: 'not-a-uuid' })],
  ],
  { success: false, error: 'invalid_input' },
  'none',
);

// Büro creates in its own organization, as itself, in one database call.
world.rpcCalls.length = 0;
assert.deepEqual(await createOffer({ ...create, clientId: ownClientId }), {
  success: true,
  offerId: ownOfferId,
});
assert.deepEqual(
  world.rpcCalls.map((call) => [call.name, call.args.p_organization_id, call.args.p_actor_id]),
  [['create_offer', ORGANIZATION_A, CALLER_ID]],
);

// The header change: a field worker is refused before the database, another
// organization's offer or recipient by the one function call, and Büro saves
// its own offer as itself.
const header = {
  offerId: ownOfferId,
  expectedVersion: 1,
  attemptKey: '96000000-0000-4000-8000-000000000002',
  title: 'Austausch Gastherme',
  siteId: null,
  contactId: null,
  recipientClientId: null,
  validUntil: '2026-12-31',
  openingText: '',
  closingText: '',
  ownerUserId: CALLER_ID,
  skontoTiers: [],
};
// The Einsatzort's Rechnungsempfänger chosen in one click.
const headerWithSitePayer = { ...header, siteId: ownSiteId, recipientClientId: sitePayerId };
signInAs(world, 'employee');
await assertRefused(
  world,
  [
    ['updateOffer', () => updateOffer(header)],
    ['updateOffer with the Einsatzort’s Rechnungsempfänger', () => updateOffer(headerWithSitePayer)],
  ],
  { success: false, error: 'not_authorized' },
  'none',
);
signInAs(world, 'buero');
refuseForeignIds(
  world,
  new Map([
    [foreignOfferId, 'offer_not_found'],
    [foreignClientId, 'recipient_not_found'],
  ]),
  { version: 2, updatedAt: '2026-11-23T08:00:00.123456+00:00' },
);
await assertRefused(
  world,
  [['updateOffer foreign offer', () => updateOffer({ ...header, offerId: foreignOfferId })]],
  { success: false, error: 'offer_not_found' },
  'one-call',
);
await assertRefused(
  world,
  [['updateOffer foreign recipient', () => updateOffer({ ...header, recipientClientId: foreignClientId })]],
  { success: false, error: 'recipient_not_found' },
  'one-call',
);
await assertRefused(
  world,
  [
    ['updateOffer without title', () => updateOffer({ ...header, title: '  ' })],
    ['updateOffer bad offer id', () => updateOffer({ ...header, offerId: 'not-a-uuid' })],
  ],
  { success: false, error: 'invalid_input' },
  'none',
);
world.rpcCalls.length = 0;
assert.deepEqual(await updateOffer(header), {
  success: true,
  offerId: ownOfferId,
  version: 2,
  updatedAt: '2026-11-23T08:00:00.123456+00:00',
});
assert.deepEqual(
  world.rpcCalls.map((call) => [
    call.name,
    call.args.p_organization_id,
    call.args.p_actor_id,
    call.args.p_offer_id,
  ]),
  [['update_offer', ORGANIZATION_A, CALLER_ID, ownOfferId]],
);
world.rpcCalls.length = 0;
assert.equal((await updateOffer(headerWithSitePayer)).success, true);
assert.deepEqual(
  world.rpcCalls.map((call) => [
    call.args.p_organization_id,
    call.args.p_site_id,
    call.args.p_recipient_client_id,
  ]),
  [[ORGANIZATION_A, ownSiteId, sitePayerId]],
);

// The content save: a field worker is refused before the database, another
// organization's offer by the one function call, and Büro saves its own
// offer as itself with the amounts the server computed, which leave out its
// Bedarfs- and Alternativposition.
const servicePosition = {
  kind: 'free' as const,
  positionType: { kind: 'normal' as const },
  name: 'Wartung Gastherme',
  description: '',
  quantity: '1.5',
  unit: 'hour',
  unitPriceCents: 7250,
  priceQuantity: 1 as const,
  taxRateBasisPoints: 1900 as const,
  cost: null,
  priceSource: { kind: 'manuell' as const },
  packageSource: null,
};
const content = {
  offerId: ownOfferId,
  expectedContentVersion: 1,
  attemptKey: '96000000-0000-4000-8000-000000000003',
  sections: [
    {
      title: 'Wartung',
      positions: [
        servicePosition,
        { kind: 'text' as const, name: 'Hinweis', description: 'Ersatzteile nach Aufwand.' },
        { ...servicePosition, name: 'Abgasmessung', positionType: { kind: 'bedarf' as const } },
        {
          ...servicePosition,
          name: 'Wartung mit Brennerreinigung',
          positionType: { kind: 'alternative' as const, alternativeTo: 1 },
        },
        {
          kind: 'adjustment' as const,
          name: 'Nachlass',
          description: '',
          adjustment: { direction: 'rabatt' as const, scope: 'titel' as const, percentHundredths: 300 },
        },
      ],
    },
  ],
};
signInAs(world, 'employee');
await assertRefused(
  world,
  [['saveOfferContent', () => saveOfferContent(content)]],
  { success: false, error: 'not_authorized' },
  'none',
);
signInAs(world, 'buero');
refuseForeignIds(world, new Map([[foreignOfferId, 'offer_not_found']]), {
  contentVersion: 2,
  updatedAt: '2026-11-26T08:00:00.123456+00:00',
});
await assertRefused(
  world,
  [['saveOfferContent foreign offer', () => saveOfferContent({ ...content, offerId: foreignOfferId })]],
  { success: false, error: 'offer_not_found' },
  'one-call',
);
await assertRefused(
  world,
  [
    ['saveOfferContent bad offer id', () => saveOfferContent({ ...content, offerId: 'not-a-uuid' })],
    [
      'saveOfferContent four decimals',
      () =>
        saveOfferContent({
          ...content,
          sections: [{ title: 'Wartung', positions: [{ ...servicePosition, quantity: '1.2345' }] }],
        }),
    ],
  ],
  { success: false, error: 'invalid_input' },
  'none',
);
world.rpcCalls.length = 0;
assert.deepEqual(await saveOfferContent(content), {
  success: true,
  offerId: ownOfferId,
  contentVersion: 2,
  updatedAt: '2026-11-26T08:00:00.123456+00:00',
});
assert.deepEqual(
  world.rpcCalls.map((call) => [
    call.name,
    call.args.p_organization_id,
    call.args.p_actor_id,
    call.args.p_offer_id,
    call.args.p_totals,
    JSON.stringify(call.args.p_sections).match(/"positionType":\{[^}]*\}|"taxSplit":\[[^\]]*\]/g),
  ]),
  [
    [
      'save_offer_content',
      ORGANIZATION_A,
      CALLER_ID,
      ownOfferId,
      // 1,5 h at 72,50 € is 108,75 €, less 3 % (3,2625 €, so 3,26 €): 105,49 €; 19 % VAT on it is 20,0431 €.
      {
        netCents: 10549,
        taxCents: 2004,
        grossCents: 12553,
        positionTypes: true,
        adjustments: true,
        packages: true,
      },
      [
        '"positionType":{"kind":"normal"}',
        '"positionType":{"kind":"bedarf"}',
        '"positionType":{"kind":"alternative","alternativeTo":1}',
        '"taxSplit":[{"taxRateBasisPoints":1900,"amountCents":-326}]',
      ],
    ],
  ],
);

// „Bearbeiten“ of a sent offer: a field worker is refused before the database,
// another organization's offer by the one function call, and Büro starts the
// next revision of its own offer as itself.
const start = {
  offerId: ownOfferId,
  expectedVersion: 2,
  attemptKey: '96000000-0000-4000-8000-000000000004',
};
signInAs(world, 'employee');
await assertRefused(
  world,
  [['startOfferRevision', () => startOfferRevision(start)]],
  { success: false, error: 'not_authorized' },
  'none',
);
for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  refuseForeignIds(world, new Map([[foreignOfferId, 'offer_not_found']]), {
    revision: 2,
    version: 3,
    updatedAt: '2026-11-27T08:00:00.123456+00:00',
    replay: false,
  });
  await assertRefused(
    world,
    [['startOfferRevision foreign offer', () => startOfferRevision({ ...start, offerId: foreignOfferId })]],
    { success: false, error: 'offer_not_found' },
    'one-call',
  );
}
await assertRefused(
  world,
  [['startOfferRevision bad offer id', () => startOfferRevision({ ...start, offerId: 'not-a-uuid' })]],
  { success: false, error: 'invalid_input' },
  'none',
);
world.rpcCalls.length = 0;
revalidated.length = 0;
assert.deepEqual(await startOfferRevision(start), {
  success: true,
  offerId: ownOfferId,
  revision: 2,
  version: 3,
  updatedAt: '2026-11-27T08:00:00.123456+00:00',
});
assert.deepEqual(
  world.rpcCalls.map((call) => [
    call.name,
    call.args.p_organization_id,
    call.args.p_actor_id,
    call.args.p_offer_id,
    call.args.p_expected_version,
  ]),
  [['start_offer_revision', ORGANIZATION_A, CALLER_ID, ownOfferId, 2]],
);
assert.deepEqual(revalidated, [`/angebote/${ownOfferId}`]);

// A refusal for another session's newer save renders the offer's page into its
// answer, so the editor can offer that content at once.
world.rpc = () => ({ data: null, error: { code: 'P0001', message: 'offer_changed' } });
revalidated.length = 0;
assert.deepEqual(await saveOfferContent(content), { success: false, error: 'offer_changed' });
assert.deepEqual(revalidated, [`/angebote/${ownOfferId}`]);

// The pages read only the caller's organization; another organization's offer reads as none.
world.rpc = ({ name }) =>
  name === 'list_offer_page'
    ? { data: { total: 0, hasAny: false, rows: [] }, error: null }
    : { data: name === 'get_offer_with_revisions' ? { offer: null, revisions: [] } : null, error: null };
world.rpcCalls.length = 0;
await renderTree(() => OffersPage({ searchParams: Promise.resolve({}) }));
await renderTree(() => OfferPage({ params: Promise.resolve({ offerId: foreignOfferId }) }));
assert.deepEqual(
  world.rpcCalls.map((call) => [call.name, call.args.p_organization_id]),
  [
    ['list_offer_page', ORGANIZATION_A],
    ['get_offer_with_revisions', ORGANIZATION_A],
    ['get_offer_extra', ORGANIZATION_A],
  ],
);

// The call shortcut dials the contact the caller's own offer names, and nobody in that contact's place.
const { readOfferPhone } = await import('@/lib/offers/contact-phone-read');
const contact = { id: ownClientId, phone: ' 030 1234567 ', is_active: true };
world.tables.offers = [
  { id: ownOfferId, organization_id: ORGANIZATION_A, contact },
  { id: foreignOfferId, organization_id: ORGANIZATION_B, contact: { ...contact, id: foreignClientId } },
];
const ownPhone = () => readOfferPhone(ORGANIZATION_A, ownOfferId);
assert.deepEqual(await ownPhone(), {
  contactId: ownClientId,
  phone: '030 1234567',
  href: 'tel:0301234567',
});
assert.equal(await readOfferPhone(ORGANIZATION_A, foreignOfferId), null, 'another organization’s contact');
contact.is_active = false;
assert.equal(await ownPhone(), null, 'a contact that left is not called');
world.failingTables.add('offers');
assert.equal(await ownPhone(), 'failed');
world.failingTables.clear();
world.tables.offers = [];

// A site may lack address parts (client_sites.street, postal_code and city allow null):
// its offer still reads, and the header names what the site has.
const { readOfferPreview, readOfferWithRevisions } = await import('@/lib/offers/reads');
/** get_offer_with_revisions's answer: the offer as get_offer_with_costs answers it, no sent revision and no decision. */
const pageOf = (offer: unknown) => ({ offer, revisions: [], decisions: { acceptances: [], closing: null } });
world.rpc = ({ name }) =>
  name === 'get_offer_with_revisions'
    ? {
        data: pageOf({
          costs: [],
          priceSources: [],
          packageSources: [],
          offer: {
            id: ownOfferId,
            offerNumber: 'ANG-2026-1',
            title: 'Heizungstausch',
            status: 'entwurf',
            version: 1,
            contentVersion: 1,
            validUntil: '2026-12-14',
            openingText: '',
            closingText: '',
            skontoTiers: [],
            client: { id: ownClientId, name: 'Haustechnik Sonnenberg GmbH' },
            site: { id: ownClientId, name: 'Lindenhof 3', street: null, postalCode: '12345', city: null },
            contact: null,
            recipient: {
              id: ownClientId,
              name: 'Haustechnik Sonnenberg GmbH',
              address: null,
              isDefault: true,
            },
            owner: null,
            work: null,
            sections: [],
          },
        }),
        error: null,
      }
    : { data: null, error: null };
const sparse = (await readOfferWithRevisions(ORGANIZATION_A, ownOfferId))?.offer;
assert.equal(sparse?.site?.address, '12345');

const chosen = { prepaymentShareBasisPoints: 5000, skontoBasisPoints: 500 };
const tiers = [{ prepaymentShareBasisPoints: 2000, skontoBasisPoints: 200 }, chosen];
function recordSnapshot(status: string, contactId: string, skontoTiers: typeof tiers = []) {
  return pageOf({
    costs: [],
    priceSources: [],
    packageSources: [],
    offer: { ...sparse, status, skontoTiers, site: null, contact: { id: contactId, name: 'Lea Schulz' } },
  });
}

// A record's page: the snapshot decides whose number shows and whether the offer awaits work.
const { OfferRecord } = await import('@/components/angebote/offer-record');
const { RecordPageFrame } = await import('@/components/shared/record-page-frame');
const { KeptRecord } = await import('@/components/shared/kept-record');
const showRecord = async (status: string, contactId: string) => {
  world.rpc = ({ name }) => ({
    data: name === 'get_offer_with_revisions' ? recordSnapshot(status, contactId) : null,
    error: null,
  });
  world.rpcCalls.length = 0;
  const page = await renderTree(() => OfferPage({ params: Promise.resolve({ offerId: ownOfferId }) }));
  const record = page.find((element) => element.type === OfferRecord);
  assert.ok(record, 'the page shows no record');
  return { phone: field(record, 'props', 'phone'), reads: world.rpcCalls.map((call) => call.name) };
};
world.tables.offers = [
  { id: ownOfferId, organization_id: ORGANIZATION_A, contact: { ...contact, is_active: true } },
];
const sentRecord = await showRecord('gesendet', ownClientId);
assert.equal(field(sentRecord.phone, 'phone'), '030 1234567');
assert.ok(!sentRecord.reads.includes('get_offer_order'), 'only an accepted offer becomes work');
assert.equal(
  (await showRecord('gesendet', foreignClientId)).phone,
  null,
  'the page dials a contact the offer no longer names',
);
assert.deepEqual(
  (await showRecord('angenommen', ownClientId)).reads,
  ['get_offer_with_revisions', 'get_offer_extra', 'get_offer_order'],
  'work read before the snapshot could miss the conversion',
);
// The draft after a sent Nachtragsangebot: once its Nachweis has a newer revision, or while that is unknown, nothing accepts or sends it.
const { OfferDraft } = await import('@/components/angebote/offer-draft');
const { OfferDraftAcceptance } = await import('@/components/angebote/offer-step-controls');
const { OfferSteps } = await import('@/components/angebote/offer-steps');
const sentRevision = {
  revision: 1,
  sentOn: '2026-11-30',
  channel: 'email',
  validUntil: '2099-12-31',
  grossCents: 100,
  recipientName: 'Haustechnik Sonnenberg GmbH',
  documentId: ownOfferId,
  sentBy: null,
};
const { OfferDecision } = await import('@/components/angebote/offer-decision');
for (const skontoTier of [null, chosen]) {
  const acceptance = {
    skontoTier,
    skontoNoneTicked: skontoTier === null,
    id: ownOfferId,
    revision: 1,
    acceptedByName: 'Erika Muster',
    acceptedOn: '2026-12-01',
    channel: 'unterschrift',
    note: '',
    chosenOptions: [],
    scope: [],
    netCents: 84,
    taxCents: 16,
    grossCents: 100,
    validUntil: sentRevision.validUntil,
    recordedBy: null,
    document: null,
    withdrawal: null,
  };
  world.rpc = ({ name }) => ({
    data:
      name === 'get_offer_with_revisions'
        ? {
            ...recordSnapshot('angenommen', ownClientId, tiers),
            revisions: [sentRevision],
            decisions: { closing: null, acceptances: [acceptance] },
          }
        : null,
    error: null,
  });
  const page = await renderTree(
    () => OfferPage({ params: Promise.resolve({ offerId: ownOfferId }) }),
    new Set([OfferRecord]),
  );
  const frame = page.find((element) => element.type === RecordPageFrame);
  const state = field(frame, 'props', 'state');
  assert.equal(field(state, 'title'), 'Heizungstausch');
  const decision = field(state, 'main', '0', 'state', 'content');
  assert.ok(isValidElement(decision) && decision.type === OfferDecision);
  const markup = renderToStaticMarkup(decision);
  assert.match(markup, /Auftragsumfang/);
  assert.match(
    markup,
    skontoTier
      ? /Skonto für Anzahlung: 5 % Skonto bei 50 % Anzahlung/
      : /Skonto für Anzahlung: Keine Stufe angekreuzt/,
  );
}
const extraWork = { kind: 'job', workId: ownClientId, number: 'A-1', title: 'Bad', projectNumber: null };
const pricedExtra = {
  extraId: ownClientId,
  title: 'Heizkörper',
  orderOfferNumber: 'ANG-2026-2',
  baseline: 'order',
  work: extraWork,
};
world.tables.offer_revisions = [
  { organization_id: ORGANIZATION_A, offer_id: ownOfferId, revision: 1, content: [], skonto_tiers: [] },
];
world.tables.organization_members = [];
for (const read of ['current', 'outdated', 'failed'] as const) {
  world.rpc = ({ name }) => {
    if (name === 'get_offer_extra') {
      return read === 'failed'
        ? { data: null, error: { code: 'P0001', message: 'unavailable' } }
        : { data: { ...pricedExtra, current: read === 'current' }, error: null };
    }
    if (name !== 'get_offer_with_revisions') return { data: null, error: null };
    const offer = { ...sparse, site: null, contact: null };
    const snapshot = pageOf({ costs: [], priceSources: [], packageSources: [], offer });
    return { data: { ...snapshot, revisions: [sentRevision] }, error: null };
  };
  const page = await renderTree(
    () => OfferPage({ params: Promise.resolve({ offerId: ownOfferId }) }),
    new Set([OfferDraft]),
  );
  const named = `with a Nachweis read as ${read}`;
  assert.equal(
    page.some((element) => element.type === OfferDraftAcceptance),
    read === 'current',
    `the Annahme ${named}`,
  );
  assert.equal(
    field(
      page.find((element) => element.type === OfferSteps),
      'props',
      'extraBlock',
    ),
    { current: null, outdated: 'outdated', failed: 'unknown' }[read],
    `the sending ${named}`,
  );
}
world.rpc = () => ({ data: null, error: { code: 'P0001', message: 'unavailable' } });
const letteredOfferId = '95000000-0000-4000-8000-00000000000a';
const failedPage = await renderTree(() =>
  OfferPage({ params: Promise.resolve({ offerId: letteredOfferId.toUpperCase() }) }),
);
assert.equal(
  field(
    failedPage.find((element) => element.type === KeptRecord),
    'props',
    'recordId',
  ),
  letteredOfferId,
  'an address in capitals drops the offer it already shows',
);
assert.equal(
  field(
    failedPage.find((element) => element.type === RecordPageFrame),
    'props',
    'state',
    'kind',
  ),
  'failed',
);

// The list's preview reads one offer's Einsatzort and responsible person for the office of its organization.
const site = { name: 'Lindenhof 3', street: 'Lindenhof 3', postal_code: '34117', city: 'Kassel' };
const profile = { first_name: 'Karla', last_name: 'Berger', email: null };
const offerRow = { id: ownOfferId, organization_id: ORGANIZATION_A };
world.tables.offers = [
  { ...offerRow, owner_user_id: CALLER_ID, client_sites: site },
  { id: foreignOfferId, organization_id: ORGANIZATION_B, owner_user_id: CALLER_ID, client_sites: site },
];
world.tables.profiles = [{ id: CALLER_ID, ...profile }];
signInAs(world, 'employee');
await assertRefused(
  world,
  [['readOfferPreview', () => readOfferPreview(ownOfferId)]],
  { success: false, error: 'not_authorized' },
  'none',
);
for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  assert.deepEqual(await readOfferPreview(ownOfferId), {
    success: true,
    preview: {
      site: { name: 'Lindenhof 3', address: 'Lindenhof 3, 34117 Kassel' },
      ownerName: 'Karla Berger',
    },
  });
  assert.deepEqual(
    await readOfferPreview(foreignOfferId),
    { success: false, error: 'offer_not_found' },
    'another organization’s offer showed its site and owner',
  );
}
// A failed lookup is a failure of the whole read, never an offer without a site or an owner.
for (const table of ['offers', 'profiles']) {
  world.failingTables.add(table);
  assert.deepEqual(await readOfferPreview(ownOfferId), { success: false, error: 'load_failed' }, table);
  world.failingTables.clear();
}
world.tables.offers = [{ ...offerRow, owner_user_id: null, client_sites: null }];
assert.deepEqual(await readOfferPreview(ownOfferId), {
  success: true,
  preview: { site: null, ownerName: null },
});

// A stored cost above what the editor takes (any article price may stand there) still loads, a
// Position saved before price sources were kept reads as „manuell“, and one without a type as normal.
world.rpc = ({ name }) =>
  name === 'get_offer_with_revisions'
    ? {
        data: pageOf({
          costs: [[{ amountCents: 250_000_000, priceQuantity: 1000 }]],
          priceSources: [[null]],
          packageSources: [[null]],
          offer: {
            ...sparse,
            site: null,
            owner: null,
            work: null,
            sections: [
              {
                title: 'Material',
                positions: [
                  {
                    kind: 'free',
                    name: 'Pressfitting 15 mm',
                    description: '',
                    quantity: '1000',
                    unit: 'piece',
                    unitPriceCents: 99_000_000,
                    priceQuantity: 1000,
                    taxRateBasisPoints: 1900,
                    source: null,
                  },
                ],
              },
            ],
          },
        }),
        error: null,
      }
    : { data: null, error: null };
const costly = (await readOfferWithRevisions(ORGANIZATION_A, ownOfferId))?.offer;
assert.deepEqual(
  costly?.sections[0]?.positions[0],
  {
    kind: 'free',
    name: 'Pressfitting 15 mm',
    description: '',
    positionType: { kind: 'normal' },
    quantity: '1000',
    unit: 'piece',
    unitPriceCents: 99_000_000,
    priceQuantity: 1000,
    taxRateBasisPoints: 1900,
    source: null,
    cost: { amountCents: 250_000_000, priceQuantity: 1000 },
    priceSource: { kind: 'manuell' },
    packageSource: null,
  },
  'a stored cost above the editor limit did not load',
);

// On a priced draft the KI entry belongs in the header, outside the empty editor's starting choices.
const { OfferKi, OfferKiButton } = await import('@/components/angebote/offer-ki');
process.env.AI_ORGANIZATION_IDS = ORGANIZATION_A;
const pricedDraft = await renderTree(
  () => OfferPage({ params: Promise.resolve({ offerId: ownOfferId }) }),
  new Set([OfferDraft]),
);
const ki = pricedDraft.find((element) => element.type === OfferKi);
assert.equal(field(ki, 'props', 'offer', 'empty'), false);
assert.ok(
  pricedDraft.some((element) => element.type === OfferKiButton),
  'priced draft lost its KI button',
);
