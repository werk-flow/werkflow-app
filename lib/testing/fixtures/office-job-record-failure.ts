import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { createElement, isValidElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { inertRouter } from '@/lib/testing/inert-router';
import { CALLER_ID, ORGANIZATION_A, ORGANIZATION_B, signInAs } from './action-boundary-world';
import { field, installPageWorld, refusal, renderTree, shownElement } from './page-render';
import { unpriced } from './reported-extra';

const job = {
  id: '6b000000-0000-4000-8000-000000000022',
  organization_id: ORGANIZATION_A,
  job_number: 'A-2026-029',
  title: 'Heizung im Technikraum prüfen',
  description: 'Vertraulicher Hinweis',
  project_id: null,
  client_id: null,
  site_id: null,
  contact_id: null,
  execution_state: 'not_started',
  execution_version: 0,
  status: 'nicht_bearbeitet',
  priority: 'mittel',
  work_leads: [],
};
const world = await installPageWorld({ jobs: [job] });
// Capture the rendered button's handler. A router refresh runs the actual page again.
let click: unknown;
const refreshes: ReturnType<typeof shownElement>[] = [];
const buttons = { ...(await import('@/components/ui/button')) };
mock.module('@/components/ui/button', () => ({
  ...buttons,
  Button(props: ComponentProps<typeof buttons.Button>) {
    click = props.onClick;
    return createElement(buttons.Button, props);
  },
}));
const refreshButton = await import('@/components/ui/refresh-button');
mock.module('@/components/ui/refresh-button', () => ({
  ...refreshButton,
  useRouterRefresh: () => ({
    isPending: false,
    refresh: () => {
      refreshes.push(shownElement(page));
    },
  }),
}));
const { default: Page } = await import('@/app/(app)/auftraege/[jobNumber]/page');
const { OfficeJobPage, WorkChargingBasisSection, WorkOrdersSection } = await import(
  '@/components/auftraege/job-detail/job-detail-content-loader'
);
const { RegionLoadError } = await import('@/components/shared/region-load-error');
const page = () => Page({ params: Promise.resolve({ jobNumber: job.job_number }) });
let membersFail = false;
world.rpc = ({ name }) =>
  name === 'get_org_members_for_user' && membersFail
    ? { data: null, error: { message: 'unavailable' } }
    : { data: null, error: null };

async function failedRecord() {
  const root = await shownElement(page);
  assert.equal(root.type, OfficeJobPage, 'only this page can keep the last read of the job');
  click = undefined;
  const html = renderToStaticMarkup(root);
  assert.match(html, /data-pattern="record-page"/, 'the failure lost the job frame');
  assert.match(html, /href="\/auftraege"/, 'no path back to the list');
  assert.match(html, /role="alert"/);
  assert.match(html, /<button[^>]*>.*Erneut versuchen<\/button>/);
  assert.equal(html.match(/<button\b/g)?.length, 1, 'only retry is available');
  assert.equal(html.includes(job.job_number), false);
  assert.equal(html.includes(job.title), false);
  assert.match(html, /<h1[^>]*>.*data-slot="skeleton".*<\/h1>/);
  assert.ok(!html.includes(job.description));
  assert.ok(!html.includes(job.id));
}

/** Only the people picker needs the members, so their failed read must not take the page. */
async function openWithoutMembers() {
  const root = await shownElement(page);
  assert.equal(root.type, OfficeJobPage);
  assert.equal(field(root.props, 'content', 'job', 'title'), job.title);
  assert.equal(field(root.props, 'content', 'members'), null, 'the picker must learn of the failure');
}

async function retryRecord() {
  assert.ok(typeof click === 'function', 'the retry button needs a handler');
  click();
  assert.equal(refreshes.length, 1, 'retry must refresh the route once');
  const recovered = await refreshes.pop();
  assert.ok(recovered);
  assert.equal(recovered.type, OfficeJobPage, 'retry must restore the job');
  assert.equal(field(recovered.props, 'content', 'job', 'title'), job.title);
}

for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  world.failingTables.add('jobs');
  await failedRecord();
  world.failingTables.clear();
  await retryRecord();
  membersFail = true;
  await openWithoutMembers();
  world.tables.jobs = [];
  assert.equal(await refusal(page), 'route-redirect:/auftraege');
  world.tables.jobs = [job];
  signInAs(world, role, ORGANIZATION_B);
  assert.equal(await refusal(page), 'route-redirect:/auftraege');
  membersFail = false;
}

// A section failure still opens the job. A project without a number stays on this route.
signInAs(world, 'admin');
const project = {
  id: '6b000000-0000-4000-8000-000000000024',
  organization_id: ORGANIZATION_A,
  name: 'Technikraum',
  client_id: null,
};
world.tables.projects = [{ ...project, project_number: null }];
world.failingTables.add('job_instruction_items');
for (const released of [false, true]) {
  process.env.AI_ORGANIZATION_IDS = released ? ORGANIZATION_A : '';
  for (const standalone of [true, false]) {
    world.tables.jobs = [{ ...job, project_id: standalone ? null : project.id }];
    const root = await shownElement(page);
    assert.equal(root.type, OfficeJobPage);
    assert.equal(field(root.props, 'content', 'instructionItems'), null);
    const content = field(root.props, 'content');
    assert.ok(content && typeof content === 'object');
    assert.equal(Object.hasOwn(content, 'kiPanel'), released);
    assert.equal(Object.hasOwn(content, 'workLeadPanel'), standalone);
  }
}
world.tables.projects = [{ ...project, project_number: 'P-2026-029' }];
assert.equal(await refusal(page), `redirect:/auftraege/projekt/P-2026-029/${job.job_number}`);
world.failingTables.clear();
world.tables.jobs = [job];

signInAs(world, 'employee');
world.rpcCalls.length = 0;
world.failingTables.add('jobs');
assert.equal((await shownElement(page)).type, RegionLoadError, 'field failures stay in the work pack');
world.failingTables.clear();
assert.equal(await refusal(page), 'redirect:/auftraege', 'unassigned employee');
world.tables.job_assignments = [
  {
    id: '6b000000-0000-4000-8000-000000000023',
    organization_id: ORGANIZATION_A,
    job_id: job.id,
    user_id: CALLER_ID,
  },
];
assert.equal(field((await shownElement(page)).props, 'data-testid'), 'field-work-pack');
assert.ok(!world.rpcCalls.some(({ name }) => name === 'get_org_members_for_user'));

// The standalone page supplies both the waiting basket and the converted order's terms to the office.
signInAs(world, 'buero');
const basketId = '6b000000-0000-4000-8000-000000000025';
const orderId = '6b000000-0000-4000-8000-000000000026';
world.tables.jobs = [
  {
    ...job,
    job_orders: [{ id: orderId }],
    job_extras: [{ id: unpriced.id }],
    job_ids_baskets: [{ id: basketId, state: 'empfangen', supplier: { name: 'Rohrhandel Weserland' } }],
  },
];
const chosenTier = { prepaymentShareBasisPoints: 5000, skontoBasisPoints: 500 };
let agreed: { tiers: (typeof chosenTier)[]; chosenTier: typeof chosenTier | null } = {
  tiers: [chosenTier],
  chosenTier,
};
const festpreisId = '6b000000-0000-4000-8000-000000000029';
const order = {
  id: orderId,
  offerId: '6b000000-0000-4000-8000-000000000027',
  offerNumber: 'ANG-2026-041',
  revision: 1,
  acceptedByName: 'Erika Muster',
  acceptedOn: '2026-11-27',
  convertedAt: '2026-11-28T09:00:00Z',
  convertedBy: null,
  scope: [],
  netCents: 0,
  taxCents: 0,
  grossCents: 0,
  changes: [],
  rateChanges: [
    {
      agreementId: '6b000000-0000-4000-8000-000000000028',
      priceDay: '2026-12-04',
      agreedAt: '2026-12-04T09:00:00Z',
      agreedBy: null,
      pricing: { condition: null, materialDiscountTenths: 0, rates: [] },
      extraTitle: 'Absperrung Heizkreis 2',
      decision: 'released',
      priceStatus: 'agreed',
    },
  ],
};
world.rpc = ({ name, args }) => {
  if (args.p_organization_id === ORGANIZATION_A && args.p_kind === 'job' && args.p_work_id === job.id) {
    if (name === 'get_work_orders') return { data: [order], error: null };
    if (name === 'get_work_extras') return { data: [unpriced], error: null };
    if (name === 'get_work_skonto_terms')
      return { data: { orders: [agreed], chargingBasis: null }, error: null };
    if (name === 'get_work_charging_bases')
      return {
        data: [
          {
            id: festpreisId,
            version: 1,
            reason: null,
            kind: 'festpreis',
            fixedPriceCents: 48000,
            fixedPriceText: 'Spülkasten tauschen',
            pricing: null,
            skontoTiers: [],
            orderedByName: 'Erika Muster',
            orderedOn: '2026-11-27',
            orderChannel: 'telefon',
            note: '',
            recordedAt: '2026-11-27T09:00:00Z',
            recordedBy: null,
          },
        ],
        error: null,
      };
  }
  return { data: null, error: null };
};
/** The page hands the sections about the order over inside its content. */
async function orderSections() {
  const { props } = await shownElement(page);
  const sections = field(props, 'content', 'ordersSection');
  assert.ok(isValidElement(sections));
  return renderTree(() => sections);
}
const office = await shownElement(page);
assert.equal(office.type, OfficeJobPage);
assert.deepEqual(field(office.props, 'content', 'waitingIdsBaskets'), [
  { id: basketId, supplierName: 'Rohrhandel Weserland' },
]);
const section = (await orderSections()).find((element) => element.type === WorkOrdersSection);
assert.deepEqual(field(section, 'props', 'skontoTerms'), [
  { prepaymentShareBasisPoints: 5000, skontoBasisPoints: 500 },
]);
assert.equal(field(section, 'props', 'orders', '0', 'id'), orderId);
assert.equal(field(section, 'props', 'orders', '0', 'rateChanges', '0', 'priceDay'), '2026-12-04');
assert.equal(field(section, 'props', 'extras', 'items', '0', 'id'), unpriced.id);

// A customer who chose no Skonto tier: the section says that none applies, so the page passes the empty list on.
agreed = { tiers: [], chosenTier: null };
const withoutSkonto = (await orderSections()).find((element) => element.type === WorkOrdersSection);
assert.deepEqual(field(withoutSkonto, 'props', 'skontoTerms'), []);

// A job without an offer shows its saved Festpreis, which carries both billing actions.
world.tables.jobs = [{ ...job, job_charging_bases: [{ id: festpreisId }] }];
const { BannerProvider } = await import('@/components/ui/banner');
const { JobChargingBasisSection } = await import('@/components/auftraege/job-detail/job-order-sections');
for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  const basis = (await orderSections()).find((element) => element.type === WorkChargingBasisSection);
  assert.equal(field(basis, 'props', 'order'), 'none');
  assert.deepEqual(field(basis, 'props', 'target'), { targetType: 'job', targetId: job.id });
  assert.equal(field(basis, 'props', 'bases', 'versions', '0', 'basis', 'fixedPriceCents'), 48000);
  // What the page hands over reaches the screen: the amount with both actions.
  assert.ok(isValidElement<ComponentProps<typeof JobChargingBasisSection>>(basis));
  const content = { children: createElement(JobChargingBasisSection, basis.props) };
  const html = renderToStaticMarkup(
    createElement(AppRouterContext.Provider, { value: inertRouter }, createElement(BannerProvider, content)),
  );
  assert.match(html, /480,00\s€/, `${role}: the Festpreis is missing`);
  assert.match(html, />Abrechnung prüfen</, `${role}: no way to the review`);
  assert.match(html, />Alles Offene abrechnen</, `${role}: no way to bill what is open`);
}

// A job without an order or material still shows its waiting basket.
world.tables.jobs = [
  {
    ...job,
    job_ids_baskets: [{ id: basketId, state: 'empfangen', supplier: { name: 'Rohrhandel Weserland' } }],
  },
];
const unordered = await shownElement(page);
assert.equal(unordered.type, OfficeJobPage);
assert.deepEqual(field(unordered.props, 'content', 'waitingIdsBaskets'), [
  { id: basketId, supplierName: 'Rohrhandel Weserland' },
]);
