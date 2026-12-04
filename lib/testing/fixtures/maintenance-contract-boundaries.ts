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
const { getMaintenanceContractDetail, getMaintenanceContractPlans, findMaintenanceContracts } = await import(
  '@/lib/maintenance/contract-reads'
);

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
