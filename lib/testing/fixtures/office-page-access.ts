// Real pages over the in-memory database. Employees cannot open office pages
// or an unassigned job, and inventory sends them only stock facts. A foreign
// organization sees no request or customer. Büro opens the same records,
// proving that each refusal answers the role or organization, not a missing row.
import assert from 'node:assert/strict';
import { CALLER_ID, ORGANIZATION_A, ORGANIZATION_B, signInAs } from './action-boundary-world';
import { field, installPageWorld, refusal, render, renderTree, type Render } from './page-render';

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

const { default: AnfragenPage } = await import('@/app/(app)/anfragen/(page)/page');
const { default: AnfrageDetailPage } = await import('@/app/(app)/anfragen/[requestId]/page');
const { default: KundenDetailPage } = await import('@/app/(app)/kunden/[clientId]/page');
const { default: DokumentePage } = await import('@/app/(app)/dokumente/page');
const { default: InventoryPage } = await import('@/app/(app)/inventar/(page)/page');
const { EmployeeInventoryContent } = await import('@/components/inventar/employee-inventory-content');
const { ListPageContent } = await import('@/components/shared/list-page');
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
const destination = { id: requestId, name: 'Fahrzeug 1', isActive: true };
const stockPage = {
  placePage: 1,
  placeTotal: 1,
  places: [
    {
      id: requestId,
      name: 'Fahrzeug 1',
      page: 1,
      total: 1,
      rows: [{ id: clientId, quantity: 7, item: { id: clientId, name: 'Kupferrohr 15 mm', unit: 'meter' } }],
    },
  ],
};
const employeeStock = { ...stockPage, locations: [destination] };
world.tables.inventory_locations = [
  {
    id: requestId,
    name: destination.name,
    is_active: true,
    organization_id: ORGANIZATION_A,
    supplier_id: clientId,
  },
  { id: colleagueId, name: 'Fremdes Lager', is_active: true, organization_id: ORGANIZATION_B },
  { id: unassignedJobId, name: 'Archiviertes Lager', is_active: false, organization_id: ORGANIZATION_A },
];
world.rpc = ({ name }) =>
  name === 'list_employee_inventory_stock'
    ? {
        data: {
          ...stockPage,
          purchase_price_cents: 12345,
          places: stockPage.places.map((place) => ({
            ...place,
            supplier_id: requestId,
            rows: place.rows.map((row) => ({ ...row, item: { ...row.item, notes: 'Office only' } })),
          })),
        },
        error: null,
      }
    : { data: null, error: null };
/** What the field worker's page hands to the browser: the stock, or the failure in its place. */
async function employeeInventory(params: typeof searchParams) {
  const elements = await renderTree(() => InventoryPage({ searchParams: params }));
  assert.ok(
    elements.every((element) => field(element, 'props', 'overview') === undefined),
    'an employee page must not carry the office overview',
  );
  const propOf = (type: unknown, ...path: string[]) =>
    field(
      elements.find((element) => element.type === type),
      'props',
      ...path,
    );
  return {
    stock: propOf(EmployeeInventoryContent, 'stock'),
    failure: propOf(ListPageContent, 'results', 'message'),
  };
}
for (const tab of ['all', 'planned', 'locations', 'movements'])
  assert.deepEqual(await employeeInventory(Promise.resolve({ tab })), {
    stock: employeeStock,
    failure: undefined,
  });
assert.ok(
  world.rpcCalls.every((call) => call.name === 'list_employee_inventory_stock'),
  'an employee page must read neither office overview nor history',
);
await render(() =>
  InventoryPage({
    searchParams: Promise.resolve({
      [`stock_page_${requestId}`]: '2',
      [`stock_page_${clientId}`]: '-1',
      stock_page_typo: '4',
      stock_places_page: '3',
      tab: 'movements',
    }),
  }),
);
assert.deepEqual(world.rpcCalls.at(-1)?.args, {
  p_organization_id: ORGANIZATION_A,
  p_pages: { [requestId]: 2, [clientId]: 1 },
  p_place_page: 3,
});
// Transfer destinations stay complete even when the stock page contains only twelve places.
world.rpc = () => ({ data: { ...stockPage, placeTotal: 14 }, error: null });
world.tables.inventory_locations = Array.from({ length: 14 }, (_, index) => ({
  id: `6a000000-0000-4000-8000-${index.toString(16).padStart(12, '0')}`,
  name: `Lager ${index}`,
  organization_id: ORGANIZATION_A,
  is_active: true,
}));
assert.equal(field((await employeeInventory(searchParams)).stock, 'locations', 'length'), 14);
world.rpc = () => ({ data: null, error: { code: 'XX000', message: 'Fixture read failure' } });
assert.deepEqual(
  await employeeInventory(searchParams),
  { stock: undefined, failure: 'Die Bestände konnten nicht geladen werden.' },
  'a failed stock read must not render empty stock',
);
world.rpc = () => ({ data: stockPage, error: null });
world.tables.inventory_locations = Array.from({ length: 10001 }, (_, index) => ({
  id: `6a000000-0000-4000-8000-${index.toString(16).padStart(12, '0')}`,
  name: `Lager ${index}`,
  organization_id: ORGANIZATION_A,
  is_active: true,
}));
assert.deepEqual(
  await employeeInventory(searchParams),
  {
    stock: undefined,
    failure:
      'Es gibt zu viele aktive Lager. Bitte das Büro, die Lager zu prüfen, und lade die Seite danach neu.',
  },
  'a destination overflow must fail visibly',
);
world.tables.inventory_locations = [];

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
assert.equal(field(request, 'props', 'read', 'data', 'request', 'summary'), 'Heizung fällt aus');
const customer = await render(pages['/kunden/[clientId]']);
assert.equal(field(customer, 'props', 'client', 'name'), 'Geschützter Kunde');
const bueroNavigation = navItemsFor('buero').map((item) => item.href);
for (const href of officeNavigation)
  assert.ok(bueroNavigation.includes(href), `the Büro navigation hides ${href}`);
