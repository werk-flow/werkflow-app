import { afterAll, beforeEach, expect, mock, spyOn, test } from 'bun:test';

// A failed read on the equipment detail must not look like missing data: the
// lookup failure is not "not found", and a failed label, actor, link,
// predecessor-history, plan or plan-scope read fails the detail instead of
// dropping links, history, a plan the replacement must ask about or the facts
// that decide its default.
const equipmentRow = {
  id: 'equipment-1',
  organization_id: 'org',
  client_id: 'client-1',
  site_id: 'site-1',
  parent_equipment_id: null,
  predecessor_equipment_id: 'equipment-0',
  equipment_number: 'ANL-2026-001',
  name: 'Wärmepumpe',
  category: 'heat_generation',
  state: 'active',
  archived_at: null,
  voided_at: null,
  version: 1,
};
/** A plan with its contract and the count of its Anlagen, as the embed returns them. */
function planScopeRow(id: string, coverageId: string | null) {
  return {
    id,
    maintenance_coverage_id: coverageId,
    coverage: coverageId ? contractRow : null,
    revision: {
      template_version_id: 'template-version-1',
      interval_months: 6,
      due_window_before_days: 7,
      due_window_after_days: 21,
      planned_duration_minutes: 90,
      next_due_basis: 'actual_completion_date',
      operational_instructions: 'Zugang im Hof',
      equipment: [{ count: 1 }],
    },
  };
}
const contractRow = {
  id: 'coverage-1',
  coverage_number: 'WV-2026-001',
  client_id: 'client-1',
  site_id: null,
  description: 'Kesselwartung',
  operational_note: 'Schlüssel im Büro',
  running_plans: [{ count: 1 }],
};
const tableRows: Record<string, unknown[]> = {
  installed_equipment: [
    equipmentRow,
    { id: 'equipment-0', equipment_number: 'ANL-2025-009', name: 'Gaskessel' },
  ],
  installed_equipment_events: [{ id: 'event-1', actor_id: 'user-1', event_type: 'registered' }],
  installed_equipment_event_links: [{ id: 'event-link-1', event_id: 'event-1', job_id: 'job-1' }],
  installed_equipment_work_links: [{ id: 'work-link-1', job_id: 'job-1', project_id: null }],
  installed_equipment_identifiers: [],
  clients: [{ id: 'client-1', name: 'Kunde' }],
  client_sites: [
    {
      id: 'site-1',
      primary_contact_id: 'chosen',
      name: 'Heizraum',
      street: null,
      postal_code: null,
      city: null,
    },
  ],
  profiles: [{ id: 'user-1', first_name: 'Erika', last_name: 'Muster', email: null }],
  jobs: [{ id: 'job-1', job_number: 'AUF-1', title: 'Wartung' }],
  maintenance_plans: [planScopeRow('plan-1', 'coverage-1')],
};
const rpcRows: Record<string, unknown[]> = {
  list_installed_equipment_predecessor_events: [
    {
      id: 'event-0',
      equipment_id: 'equipment-0',
      actor_id: 'user-1',
      event_type: 'maintenance_plan_left',
      after_snapshot: { subject: { maintenancePlanNumber: 'WPL-2026-004' } },
    },
  ],
  list_installed_equipment_replacement_plans: [
    {
      plan_id: 'plan-1',
      plan_number: 'WPL-2026-003',
      plan_version: 4,
      plan_status: 'active',
      template_name: 'Heizungswartung',
      next_due_date: null,
    },
  ],
};
let failing: string | null = null;
let lookupRow: unknown = equipmentRow;

const admin = {
  rpc: async (name: string) =>
    failing === name
      ? { data: null, error: { code: 'boom', message: 'boom' } }
      : { data: rpcRows[name] ?? [], error: null },
  from: (table: string) => {
    const failure = { code: 'boom', message: 'boom' };
    const builder = {
      select: () => builder,
      eq: () => builder,
      is: () => builder,
      or: () => builder,
      in: () => builder,
      order: () => builder,
      range: () => builder,
      maybeSingle: async () =>
        failing === `${table}:lookup`
          ? { data: null, error: failure }
          : {
              data: table === 'installed_equipment' ? lookupRow : (tableRows[table]?.[0] ?? null),
              error: null,
            },
      then: (resolve: (result: { data: unknown[] | null; error: typeof failure | null }) => void) =>
        resolve(
          failing === table ? { data: null, error: failure } : { data: tableRows[table] ?? [], error: null },
        ),
    };
    return builder;
  },
};

mock.module('next/cache', () => ({
  updateTag: () => undefined,
  revalidatePath: () => undefined,
  cacheTag: () => undefined,
}));
mock.module('@/lib/jobs/auth', () => ({
  authenticateAndAuthorize: async () => ({
    success: true,
    context: { orgId: 'org', userId: 'user', role: 'admin', isManagerOrAbove: true },
  }),
}));
mock.module('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => admin }));

const { getInstalledEquipmentDetailByNumber } = await import('./actions');
const loggedFailures = spyOn(console, 'error').mockImplementation(() => undefined);
afterAll(() => loggedFailures.mockRestore());

beforeEach(() => {
  failing = null;
  lookupRow = equipmentRow;
  loggedFailures.mockClear();
});

test('the detail labels its history and work links from complete reads', async () => {
  const result = await getInstalledEquipmentDetailByNumber('anl-2026-001');
  if (!result.success) throw new Error(result.error);
  expect(result.equipment.events.map((event) => event.actorName)).toEqual(['Erika Muster']);
  expect(result.equipment.events[0]?.links.map((link) => link.label)).toEqual(['Auftrag AUF-1']);
  expect(result.equipment.workLinks.map((link) => link.label)).toEqual(['Auftrag AUF-1']);
});

test('the detail carries the Vorgänger history and the running plans a replacement asks about', async () => {
  const result = await getInstalledEquipmentDetailByNumber('ANL-2026-001');
  if (!result.success) throw new Error(result.error);
  expect(
    result.equipment.predecessorHistory.events.map((event) => [event.equipmentNumber, event.subjectLabel]),
  ).toEqual([['ANL-2025-009', 'Wartungsplan WPL-2026-004']]);
  expect(result.equipment.predecessorHistory.nextOffset).toBeNull();
  expect(result.equipment.replacementPlans).toEqual([
    {
      id: 'plan-1',
      planNumber: 'WPL-2026-003',
      version: 4,
      status: 'active',
      templateName: 'Heizungswartung',
      nextDueDate: null,
      coversOtherEquipment: false,
      terms: {
        templateVersionId: 'template-version-1',
        intervalMonths: 6,
        dueWindowBeforeDays: 7,
        dueWindowAfterDays: 21,
        plannedDurationMinutes: 90,
        nextDueBasis: 'actual_completion_date',
        operationalInstructions: 'Zugang im Hof',
      },
      contract: {
        id: 'coverage-1',
        coverageNumber: 'WV-2026-001',
        clientId: 'client-1',
        siteId: null,
        description: 'Kesselwartung',
        operationalNote: 'Schlüssel im Büro',
      },
    },
  ]);
  expect(result.equipment.replacementPlansOverflow).toBe(false);
});

test('an Anlage with more running plans than one replacement carries reports the overflow, never a silent cut', async () => {
  const running = rpcRows.list_installed_equipment_replacement_plans ?? [];
  rpcRows.list_installed_equipment_replacement_plans = Array.from({ length: 51 }, (_, index) => ({
    plan_id: `plan-${index}`,
    plan_number: `WPL-2026-${String(index).padStart(3, '0')}`,
    plan_version: 1,
    plan_status: 'active',
    template_name: 'Heizungswartung',
    next_due_date: null,
  }));
  const scopes = tableRows.maintenance_plans;
  tableRows.maintenance_plans = Array.from({ length: 50 }, (_, index) =>
    planScopeRow(`plan-${index}`, 'coverage-1'),
  );
  try {
    const result = await getInstalledEquipmentDetailByNumber('ANL-2026-001');
    if (!result.success) throw new Error(result.error);
    expect(result.equipment.replacementPlans).toHaveLength(50);
    expect(result.equipment.replacementPlansOverflow).toBe(true);
  } finally {
    rpcRows.list_installed_equipment_replacement_plans = running;
    tableRows.maintenance_plans = scopes ?? [];
  }
});

test('a failed lookup is a load failure, while a missing row is not found', async () => {
  failing = 'installed_equipment:lookup';
  expect(await getInstalledEquipmentDetailByNumber('ANL-2026-001')).toEqual({
    success: false,
    error: 'installed_equipment_load_failed',
  });
  expect(loggedFailures).toHaveBeenCalled();
  failing = null;
  lookupRow = null;
  expect(await getInstalledEquipmentDetailByNumber('ANL-2026-001')).toEqual({
    success: false,
    error: 'installed_equipment_not_found',
  });
});

test('a failed related read fails the detail and is logged', async () => {
  for (const table of [
    'client_sites:lookup',
    'client_contacts:lookup',
    'installed_equipment_events',
    'installed_equipment_event_links',
    'installed_equipment_work_links',
    'profiles',
    'jobs',
    'list_installed_equipment_predecessor_events',
    'list_installed_equipment_replacement_plans',
    'maintenance_plans',
  ]) {
    failing = table;
    loggedFailures.mockClear();
    expect(await getInstalledEquipmentDetailByNumber('ANL-2026-001')).toEqual({
      success: false,
      error: 'installed_equipment_load_failed',
    });
    expect(loggedFailures).toHaveBeenCalled();
  }
});

for (const table of ['maintenance_plans']) {
  test(`missing ${table} rows fail the detail instead of hiding a renewal`, async () => {
    const saved = tableRows[table];
    tableRows[table] = [];
    try {
      expect(await getInstalledEquipmentDetailByNumber('ANL-2026-001')).toEqual({
        success: false,
        error: 'installed_equipment_load_failed',
      });
    } finally {
      tableRows[table] = saved ?? [];
    }
  });
}

test('a missing contract embed fails instead of treating a bound plan as unassigned', async () => {
  const saved = tableRows.maintenance_plans;
  tableRows.maintenance_plans = [{ ...planScopeRow('plan-1', 'coverage-1'), coverage: null }];
  try {
    expect(await getInstalledEquipmentDetailByNumber('ANL-2026-001')).toEqual({
      success: false,
      error: 'installed_equipment_load_failed',
    });
  } finally {
    tableRows.maintenance_plans = saved ?? [];
  }
});
