import assert from 'node:assert/strict';
import { installActionWorld, signInAs, ORGANIZATION_A, ORGANIZATION_B } from './action-boundary-world';

const ownId = '8e100000-0000-4000-8000-000000000001';
const foreignId = '8e100000-0000-4000-8000-000000000002';
const world = installActionWorld({
  maintenance_coverages: [
    {
      id: ownId,
      organization_id: ORGANIZATION_A,
      coverage_number: 'WDV-2026-1',
      client_id: ownId,
      site_id: null,
      status: 'active',
      running_plans: [{ count: 0 }],
    },
    {
      id: foreignId,
      organization_id: ORGANIZATION_B,
      coverage_number: 'WDV-2026-2',
      client_id: foreignId,
      site_id: null,
      status: 'active',
    },
  ],
  maintenance_plans: [],
  clients: [{ id: ownId, organization_id: ORGANIZATION_A, name: 'Hausverwaltung Lindenhof GmbH' }],
});
const {
  getMaintenanceContractDetail,
  getMaintenanceContractFiles,
  getMaintenanceContractPlans,
  findMaintenanceContracts,
} = await import('@/lib/maintenance/contract-reads');

signInAs(world, 'employee');
for (const coverageNumber of ['WDV-2026-1', 'WDV-2026-2']) {
  assert.deepEqual(await getMaintenanceContractPlans({ coverageNumber, page: 1 }), {
    success: false,
    error: 'not_authorized',
  });
  assert.deepEqual(await getMaintenanceContractDetail({ coverageNumber, page: 1 }), {
    success: false,
    error: 'not_authorized',
  });
}
assert.deepEqual(await findMaintenanceContracts('WDV'), { success: false, error: 'not_authorized' });
assert.equal(world.adminClientRequests, 0, 'employees, assigned or not, never create a privileged reader');

for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  assert.deepEqual(await getMaintenanceContractPlans({ coverageNumber: 'WDV-2026-2', page: 1 }), {
    success: false,
    error: 'maintenance_coverage_not_found',
  });
  assert.deepEqual(await getMaintenanceContractDetail({ coverageNumber: 'WDV-2026-2', page: 1 }), {
    success: false,
    error: 'maintenance_coverage_not_found',
  });
  const result = await getMaintenanceContractDetail({ coverageNumber: 'WDV-2026-1', page: 1 });
  assert.equal(result.success, true);
  if (!result.success) throw new Error('Contract detail failed.');
  assert.equal(result.detail.coverage.clientName, 'Hausverwaltung Lindenhof GmbH');
  assert.equal(result.detail.coverage.siteName, null);
  const plans = await getMaintenanceContractPlans({ coverageNumber: 'WDV-2026-1', page: 1 });
  if (!plans.success) throw new Error('Empty plan page failed.');
  assert.deepEqual(plans.planPage.plans, []);
}
// The server pages before projecting plans, and the total is not the page length.
const revisionId = '8e100000-0000-4000-8000-000000000003';
const templateId = '8e100000-0000-4000-8000-000000000004';
const siteId = '8e100000-0000-4000-8000-000000000005';
world.tables.maintenance_plans = Array.from({ length: 51 }, (_, i) => ({
  id: `plan-${i}`,
  organization_id: ORGANIZATION_A,
  plan_number: `WP-2026-${i + 1}`,
  client_id: ownId,
  site_id: siteId,
  maintenance_coverage_id: ownId,
  current_revision_id: revisionId,
  status: 'terminated',
  archived_at: null,
}));
world.tables.maintenance_plan_revisions = [
  {
    id: revisionId,
    organization_id: ORGANIZATION_A,
    template_version_id: templateId,
    interval_months: 6,
  },
];
world.tables.client_sites = [{ id: siteId, organization_id: ORGANIZATION_A, name: 'Lindenhof 1' }];
world.tables.work_template_versions = [
  { id: templateId, organization_id: ORGANIZATION_A, name: 'Heizungswartung' },
];
const equipmentId = '8e100000-0000-4000-8000-000000000006';
world.tables.maintenance_plan_revision_equipment = [
  { organization_id: ORGANIZATION_A, maintenance_plan_revision_id: revisionId, equipment_id: equipmentId },
];
world.tables.installed_equipment = [
  {
    id: equipmentId,
    organization_id: ORGANIZATION_A,
    equipment_number: 'ANL-2026-001',
    name: 'Gastherme Lindenhof',
    archived_at: '2026-11-01T10:00:00Z',
    voided_at: null,
  },
];
const secondPage = await getMaintenanceContractPlans({ coverageNumber: 'WDV-2026-1', page: 2 });
if (!secondPage.success) throw new Error('Second contract page failed.');
assert.equal(secondPage.planPage.total, 51);
assert.deepEqual(
  secondPage.planPage.plans.flatMap((plan) => plan.equipment.map((item) => item.name)),
  ['Gastherme Lindenhof'],
  'an ended plan still identifies its archived Anlage',
);
assert.deepEqual(
  secondPage.planPage.plans.map((plan) => [plan.planNumber, plan.siteName, plan.intervalMonths]),
  [['WP-2026-51', 'Lindenhof 1', 6]],
);
world.failingTables.add('maintenance_plan_revisions');
assert.deepEqual(await getMaintenanceContractPlans({ coverageNumber: 'WDV-2026-1', page: 2 }), {
  success: false,
  error: 'maintenance_load_failed',
});
assert.equal(
  (await getMaintenanceContractDetail({ coverageNumber: 'WDV-2026-1', page: 2 })).success,
  true,
  'a failed plan revision never hides the contract facts',
);
world.failingTables.clear();
world.tables.maintenance_plans = world.tables.maintenance_plans?.slice(0, 50) ?? [];
const recoveredAtBoundary = await getMaintenanceContractPlans({ coverageNumber: 'WDV-2026-1', page: 2 });
if (!recoveredAtBoundary.success) throw new Error('Exactly one remaining page failed to recover.');
assert.equal(recoveredAtBoundary.planPage.page, 1, '51 → 50 plans must recover from an empty success');
assert.equal(recoveredAtBoundary.planPage.total, 50);
assert.equal(recoveredAtBoundary.planPage.plans.length, 50);
world.tables.maintenance_plans = world.tables.maintenance_plans?.slice(0, 1) ?? [];
const recovered = await getMaintenanceContractPlans({ coverageNumber: 'WDV-2026-1', page: 2 });
if (!recovered.success) throw new Error('Shrinking list failed to recover.');
assert.equal(recovered.planPage.page, 1);
assert.equal(recovered.planPage.total, 1);
assert.equal(recovered.planPage.plans[0]?.planNumber, 'WP-2026-1');
world.failingTables.add('maintenance_plans');
assert.deepEqual(await getMaintenanceContractPlans({ coverageNumber: 'WDV-2026-1', page: 2 }), {
  success: false,
  error: 'maintenance_load_failed',
});
world.failingTables.clear();

// Only the primary contact of the contract's own site can be called, and only its address leads there.
const contractSite = {
  id: siteId,
  organization_id: ORGANIZATION_A,
  client_id: ownId,
  name: 'Lindenhof 1',
  street: 'Testweg 1',
  city: 'Kassel',
  primary_contact_id: 'chosen',
};
const primary = {
  id: 'chosen',
  organization_id: ORGANIZATION_A,
  client_id: ownId,
  site_id: siteId,
  is_active: true,
  name: 'Kim Beispiel',
  phone: '030 5550100',
};
const siteCoverage = { ...world.tables.maintenance_coverages?.[0], id: 'site', site_id: siteId };
world.tables.maintenance_coverages?.push({ ...siteCoverage, coverage_number: 'WDV-2026-3' });

async function readSite(contact: Record<string, unknown> = {}, site: Record<string, unknown> = {}) {
  world.tables.client_sites = [{ ...contractSite, ...site }];
  world.tables.client_contacts = [
    { ...primary, id: 'fallback', phone: '030 5550199', is_primary: true },
    { ...primary, ...contact },
  ];
  const result = await getMaintenanceContractDetail({ coverageNumber: 'WDV-2026-3', page: 1 });
  assert.ok(result.success, JSON.stringify(result));
  assert.ok(result.detail.site, 'a contract for one site names it');
  return result.detail.site;
}

for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  assert.deepEqual(await readSite(), {
    siteName: 'Lindenhof 1',
    siteAddress: 'Testweg 1, Kassel',
    contactName: primary.name,
    contactPhone: primary.phone,
    routeAddress: 'Testweg 1, Kassel',
  });
  assert.equal((await readSite({ site_id: null })).contactPhone, primary.phone);
  for (const mismatch of [
    { organization_id: ORGANIZATION_B },
    { client_id: foreignId },
    { site_id: foreignId },
    { is_active: false },
    { phone: ' ' },
    { id: 'other' },
  ]) {
    const { contactName, contactPhone, routeAddress } = await readSite(mismatch);
    assert.deepEqual([contactName, contactPhone], [null, null], JSON.stringify(mismatch));
    assert.equal(routeAddress, 'Testweg 1, Kassel', 'directions do not depend on the contact');
  }
  const withoutStreet = await readSite({}, { street: ' ' });
  assert.deepEqual([withoutStreet.routeAddress, withoutStreet.contactPhone], [null, primary.phone]);
  assert.equal((await readSite({}, { primary_contact_id: null })).contactPhone, null);
  const everySite = await getMaintenanceContractDetail({ coverageNumber: 'WDV-2026-1', page: 1 });
  assert.ok(everySite.success && everySite.detail.site === null, 'no single site, so no call and no route');
}
for (const foreign of [{ client_id: foreignId }, { organization_id: ORGANIZATION_B }]) {
  world.tables.client_sites = [{ ...contractSite, ...foreign }];
  const result = await getMaintenanceContractDetail({ coverageNumber: 'WDV-2026-3', page: 1 });
  assert.ok(result.success && result.detail.site === null, 'a foreign site gives no address and no contact');
}
// The contact fails alone: the contract keeps its facts, and with them its plans and files.
world.tables.client_sites = [contractSite];
world.failingTables.add('client_contacts');
const unread = await getMaintenanceContractDetail({ coverageNumber: 'WDV-2026-3', page: 1 });
assert.ok(unread.success, 'a failed contact read never fails the contract');
assert.deepEqual([unread.detail.site, unread.detail.coverage.siteName], [null, 'Lindenhof 1']);
world.failingTables.clear();

// The record's files: the office of the contract's own organization, nobody else.
const { getMaintenanceCoverageDocuments } = await import('@/lib/documents/actions');
world.tables.document_links = [];
signInAs(world, 'employee');
assert.deepEqual(await getMaintenanceCoverageDocuments(ownId), { success: false, error: 'not_authorized' });
assert.deepEqual(await getMaintenanceContractFiles({ coverageNumber: 'WDV-2026-1' }), {
  success: false,
  error: 'not_authorized',
});
for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  assert.deepEqual(await getMaintenanceCoverageDocuments(foreignId), {
    success: false,
    error: 'maintenance_coverage_not_found',
  });
  assert.deepEqual(await getMaintenanceCoverageDocuments(ownId), { success: true, documents: [] });
  // The page asks by number: another organization's number finds nothing.
  assert.deepEqual(await getMaintenanceContractFiles({ coverageNumber: 'WDV-2026-2' }), {
    success: false,
    error: 'maintenance_coverage_not_found',
  });
  assert.deepEqual(await getMaintenanceContractFiles({ coverageNumber: 'WDV-2026-1' }), {
    success: true,
    files: { coverageId: ownId, documents: [] },
  });
  // The page shows a contract of another organization with the same number: these are not its files or plans.
  const shown = { coverageNumber: 'WDV-2026-1', contractId: foreignId };
  const notFound = { success: false, error: 'maintenance_coverage_not_found' };
  assert.deepEqual(await getMaintenanceContractFiles(shown), notFound);
  assert.deepEqual(await getMaintenanceContractPlans({ ...shown, page: 1 }), notFound);
  assert.ok((await getMaintenanceContractFiles({ ...shown, contractId: ownId })).success);
}

const { searchEverywhere } = await import('@/lib/search/global-search-server');
world.rpc = ({ name, args }) => {
  assert.equal(name, 'search_coverage_options');
  assert.equal(args.p_organization_id, ORGANIZATION_A);
  const options =
    String(args.p_search) === 'WDV-2026-2'
      ? []
      : [
          {
            id: ownId,
            coverageNumber: 'WDV-2026-1',
            reference: 'Altvertrag 4711',
            clientId: ownId,
            siteId: null,
          },
        ];
  return { data: { options, hasMore: false }, error: null };
};
for (const query of ['WDV-2026-1', 'Altvertrag 4711', 'WDV-2026-2']) {
  const result = await searchEverywhere({
    organizationId: ORGANIZATION_A,
    query,
    sources: ['wartungsvertraege'],
  });
  assert.equal(result.success, true);
  if (!result.success) throw new Error('Contract search failed.');
  assert.equal(result.groups[0]?.status, 'loaded');
  const hits = result.groups.flatMap((group) => (group.status === 'loaded' ? group.hits : []));
  assert.equal(hits.length, query === 'WDV-2026-2' ? 0 : 1);
  if (hits.length) assert.equal(hits[0]?.href, '/service/wartung/vertraege/WDV-2026-1');
}
signInAs(world, 'employee');
const employeeSearch = await searchEverywhere({
  organizationId: ORGANIZATION_A,
  query: 'WDV-2026-1',
  sources: ['wartungsvertraege'],
});
assert.deepEqual(employeeSearch, { success: true, query: 'WDV-2026-1', groups: [] });
signInAs(world, 'buero');
world.failingTables.add('maintenance_coverages');
assert.deepEqual(await getMaintenanceContractDetail({ coverageNumber: 'WDV-2026-1', page: 1 }), {
  success: false,
  error: 'maintenance_load_failed',
});
