// Real pages over the in-memory database. Employees cannot open office pages
// or an unassigned job, and inventory sends them only stock facts. A foreign
// organization sees no request or customer. Büro opens the same records,
// proving that each refusal answers the role or organization, not a missing row.
import assert from 'node:assert/strict';
import { CALLER_ID, ORGANIZATION_A, ORGANIZATION_B, signInAs } from './action-boundary-world';
import { field, installPageWorld, refusal, render, type Render } from './page-render';

const requestId = '6a000000-0000-4000-8000-000000000001';
const clientId = '6a000000-0000-4000-8000-000000000002';
const unassignedJobId = '6a000000-0000-4000-8000-000000000003';
const colleagueId = '6a000000-0000-4000-8000-000000000004';
const unassignedJobNumber = 'A-2026-077';
const now = '2026-10-01T08:00:00.000Z';

const emptyInventoryPage = {
  ids: [],
  supportIds: [],
  total: 0,
  locationIds: [],
  locationCounts: {},
  summary: {
    totalItems: 0,
    shortfallItems: 0,
    lowStockItems: 0,
    outOfStockItems: 0,
    plannedQuantity: 0,
    totalOnHand: 0,
    stockedItems: 0,
    plannedItems: 0,
  },
};

const world = await installPageWorld({
  client_requests: [
    {
      id: requestId,
      organization_id: ORGANIZATION_A,
      request_number: 'ANF-2026-001',
      client_id: null,
      contact_id: null,
      site_id: null,
      caller_name: 'Erika Muster',
      caller_phone: null,
      caller_email: null,
      caller_address: null,
      summary: 'Heizung fällt aus',
      details: null,
      category: 'stoerung_reparatur',
      urgency: 'hoch',
      source: 'telefon',
      status: 'offen',
      assigned_to: null,
      received_at: now,
      closed_reason: null,
      closed_note: null,
      closed_by: null,
      closed_at: null,
      converted_job_id: null,
      converted_project_id: null,
      converted_by: null,
      converted_at: null,
      created_by: CALLER_ID,
      created_at: now,
      updated_at: now,
    },
  ],
  client_request_events: [],
  service_cases: [],
  clients: [
    { id: clientId, organization_id: ORGANIZATION_A, name: 'Geschützter Kunde', client_type: 'privat' },
  ],
  jobs: [
    {
      id: unassignedJobId,
      organization_id: ORGANIZATION_A,
      job_number: unassignedJobNumber,
      title: 'Bad sanieren',
      project_id: null,
      client_id: null,
      site_id: null,
      contact_id: null,
    },
  ],
  job_assignments: [
    {
      id: '6a000000-0000-4000-8000-000000000005',
      organization_id: ORGANIZATION_A,
      job_id: unassignedJobId,
      user_id: colleagueId,
    },
  ],
});

const { default: AnfragenPage } = await import('@/app/(app)/anfragen/page');
const { default: AnfrageDetailPage } = await import('@/app/(app)/anfragen/[requestId]/page');
const { default: KundenDetailPage } = await import('@/app/(app)/kunden/[clientId]/page');
const { default: DokumentePage } = await import('@/app/(app)/dokumente/page');
const { default: InventoryPage } = await import('@/app/(app)/inventar/page');
const { default: JobDetailPage } = await import('@/app/(app)/auftraege/[jobNumber]/page');
const { getJobByNumber } = await import('@/lib/jobs/actions');
const { navItemsFor } = await import('@/components/sidebar/sidebar-nav-items');

const searchParams = Promise.resolve({});
const pages = {
  '/anfragen': () => AnfragenPage({ searchParams }),
  '/anfragen/[requestId]': () => AnfrageDetailPage({ params: Promise.resolve({ requestId }) }),
  '/kunden/[clientId]': () => KundenDetailPage({ params: Promise.resolve({ clientId }), searchParams }),
  '/dokumente': () => DokumentePage({ searchParams }),
} satisfies Record<string, Render>;
const officeNavigation = ['/anfragen', '/kunden', '/dokumente'];

// A field worker reaches no office page and finds none of them in the navigation.
signInAs(world, 'employee');
for (const [route, page] of Object.entries(pages))
  assert.equal(await refusal(page), 'redirect:/dashboard', `employee on ${route}`);
const employeeNavigation = navItemsFor('employee').map((item) => item.href);
for (const href of officeNavigation)
  assert.ok(!employeeNavigation.includes(href), `the employee navigation shows ${href}`);

// Employee URL parameters cannot open an office view or cause an office RPC read.
assert.ok(employeeNavigation.includes('/inventar'));
const stockItem = {
  id: clientId,
  organization_id: ORGANIZATION_A,
  name: 'Kupferrohr 15 mm',
  unit: 'meter',
  is_active: true,
  track_quantity: true,
  purchase_price_cents: 12345,
  supplier_id: requestId,
  notes: 'Office only',
};
const stockPlace = { id: requestId, organization_id: ORGANIZATION_A, name: 'Fahrzeug 1', is_active: true };
world.tables.inventory_items = [
  stockItem,
  { ...stockItem, id: colleagueId, organization_id: ORGANIZATION_B },
  { ...stockItem, id: unassignedJobId, is_active: false },
];
world.tables.inventory_locations = [
  stockPlace,
  { ...stockPlace, id: colleagueId, organization_id: ORGANIZATION_B },
  { ...stockPlace, id: unassignedJobId, is_active: false },
];
world.tables.inventory_stock_levels = [
  {
    id: clientId,
    organization_id: ORGANIZATION_A,
    item_id: clientId,
    location_id: requestId,
    quantity_on_hand: 7,
  },
  {
    id: colleagueId,
    organization_id: ORGANIZATION_B,
    item_id: colleagueId,
    location_id: colleagueId,
    quantity_on_hand: 99,
  },
  {
    id: unassignedJobId,
    organization_id: ORGANIZATION_A,
    item_id: clientId,
    location_id: unassignedJobId,
    quantity_on_hand: 88,
  },
];
for (const tab of ['all', 'planned', 'locations', 'movements']) {
  const inventory = await render(() => InventoryPage({ searchParams: Promise.resolve({ tab }) }));
  assert.deepEqual(field(inventory, 'props', 'stock'), {
    locations: [{ id: requestId, name: 'Fahrzeug 1', isActive: true }],
    rows: [
      {
        id: clientId,
        locationId: requestId,
        quantity: 7,
        item: { id: clientId, name: 'Kupferrohr 15 mm', unit: 'meter' },
      },
    ],
  });
  assert.equal(field(inventory, 'props', 'overview'), undefined);
}
assert.equal(world.rpcCalls.length, 0, 'an employee page must read neither office overview nor history');
world.failingTables.add('inventory_stock_levels');
const failedStock = await render(() => InventoryPage({ searchParams }));
assert.equal(
  field(failedStock, 'props', 'stock'),
  undefined,
  'a failed stock read must not render empty stock',
);
world.failingTables.clear();

// A field worker does not open a job of the own organization that is not assigned to them: the job
// reader refuses it itself, not only the page's later assignment check.
assert.deepEqual(await getJobByNumber(unassignedJobNumber), { success: false, error: 'not_authorized' });
assert.equal(
  await refusal(() => JobDetailPage({ params: Promise.resolve({ jobNumber: unassignedJobNumber }) })),
  'redirect:/auftraege',
);

// A member of another organization finds neither the request nor the customer by its id.
signInAs(world, 'admin', ORGANIZATION_B);
assert.equal(await refusal(pages['/anfragen/[requestId]']), 'notFound');
assert.equal(await refusal(pages['/kunden/[clientId]']), 'route-redirect:/kunden');

// Büro of the owning organization opens every page, the request and the customer.
signInAs(world, 'buero');
world.rpc = ({ name }) =>
  name === 'list_inventory_page' ? { data: emptyInventoryPage, error: null } : { data: null, error: null };
for (const [route, page] of Object.entries(pages)) {
  assert.equal(field(await render(page), 'props', 'href'), undefined, `buero on ${route} was redirected`);
}
const request = await render(pages['/anfragen/[requestId]']);
assert.equal(field(request, 'props', 'data', 'request', 'summary'), 'Heizung fällt aus');
const customer = await render(pages['/kunden/[clientId]']);
assert.equal(field(customer, 'props', 'client', 'name'), 'Geschützter Kunde');
const bueroNavigation = navItemsFor('buero').map((item) => item.href);
for (const href of officeNavigation)
  assert.ok(bueroNavigation.includes(href), `the Büro navigation hides ${href}`);
