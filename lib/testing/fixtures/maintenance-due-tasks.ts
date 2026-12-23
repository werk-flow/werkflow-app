// The office's „Fällige Wartungen“ tasks through the real caller resolution,
// the real set reader and the real derivation, over a stand-in of
// read_attention_first_sets that answers per organization. Admin and Büro of
// organization A get A's open due items that are überfällig or due within 14
// days, earliest first; a foreign cookie still reads only the caller's
// organization; organization B's office sees only B's item; a field worker
// gets no task and asks for no office set; an overflowing set fails
// the derivation instead of a shortened list.
import assert from 'node:assert/strict';
import { setSystemTime } from 'bun:test';
import type { DueMaintenanceRow } from '@/lib/attention/maintenance-due-tasks';
import { LIST_ROW_CAP } from '@/lib/supabase/query-batches';
import { ORGANIZATION_A, ORGANIZATION_B, installActionWorld, signInAs } from './action-boundary-world';

// Thu 26.11.2026, 10:00 Berlin.
setSystemTime(new Date('2026-11-26T09:00:00.000Z'));

const overdueId = '87000000-0000-4000-8000-000000000001';
const todayId = '87000000-0000-4000-8000-000000000002';
const lastLeadDayId = '87000000-0000-4000-8000-000000000003';
const beyondLeadId = '87000000-0000-4000-8000-000000000004';
const foreignId = '87000000-0000-4000-8000-000000000005';

const due = (id: string, dueDate: string, overrides: Partial<DueMaintenanceRow> = {}): DueMaintenanceRow => ({
  id,
  due_date: dueDate,
  plan_number: 'WPL-2026-0007',
  site_name: 'Heizzentrale Lindenhof',
  equipment_names: ['Gasbrennwertkessel'],
  ...overrides,
});

const setsByOrganization = new Map<string, DueMaintenanceRow[]>([
  [
    ORGANIZATION_A,
    [
      due(overdueId, '2026-11-02'),
      due(todayId, '2026-11-26', { equipment_names: ['Enthärtungsanlage', 'Speicher'] }),
      due(lastLeadDayId, '2026-12-10', { site_name: null, equipment_names: [] }),
      // A set read on an earlier day may still hold it; the Berlin day of the read decides.
      due(beyondLeadId, '2026-12-11'),
    ],
  ],
  [ORGANIZATION_B, [due(foreignId, '2026-11-20', { plan_number: 'WPL-FREMD' })]],
]);

let lookaheadDays = 14;
let legacyOverflow = false;
const world = installActionWorld({});
world.rpc = ({ name, args }) => {
  assert.equal(name, 'read_attention_first_sets');
  const organizationId = String(args.p_organization_id);
  const person = {
    own_record_id: null,
    dispatch_recipients: [],
    vacation_decisions: [],
    sickness_reports: [],
    artifacts: [],
    due_defects: [],
    approvals: null,
  };
  if (args.p_is_office !== true) return { data: person, error: null };
  return {
    data: {
      ...person,
      approvals: {
        time_entries_wait: false,
        time_corrections_wait: false,
        vacations_wait: false,
        handover_jobs: [],
        handover_projects: [],
        handover_candidates: [],
      },
      maintenance_lookahead_days: organizationId === ORGANIZATION_A ? lookaheadDays : 14,
      requests: [],
      access_proposals: [],
      overdue_jobs: [],
      due_maintenance: legacyOverflow
        ? Array.from({ length: LIST_ROW_CAP + 1 }, () => due(overdueId, '2026-11-02'))
        : [],
      configured_due_maintenance: setsByOrganization.get(organizationId) ?? [],
      order_extras: [],
      ai_approvals: [],
      ai_memory_proposals: [],
      visit_reports: [],
      open_absences: { vacations: [], leaverWindows: [] },
      change_requests_wait: false,
      join_requests_wait: false,
      dispatch_challenges: [],
      parking_reviews: [],
      manager_user_ids: [],
      follow_ups: [],
      certification_ends: [],
    },
    error: null,
  };
};

const { resolveActionContext } = await import('@/lib/org/action-context');
const { readAttentionFirstSets } = await import('@/lib/attention/first-sets');
const { deriveMaintenanceDueTasks } = await import('@/lib/attention/maintenance-due-tasks');

async function derivedForCaller() {
  const auth = await resolveActionContext();
  assert.ok(auth.success, JSON.stringify(auth));
  const first = await readAttentionFirstSets(auth.context, '2026-11-26');
  if (!first) return { tasks: [], failed: true };
  return { tasks: deriveMaintenanceDueTasks(first, '2026-11-26'), failed: false };
}

async function tasksOfCaller() {
  const derived = await derivedForCaller();
  assert.equal(derived.failed, false);
  return derived.tasks;
}

// The office of organization A: overdue, due today and due on the 14th day, earliest first.
signInAs(world, 'buero');
assert.deepEqual(await tasksOfCaller(), [
  {
    sourceType: 'maintenance_due',
    sourceId: overdueId,
    equipmentLabel: 'Gasbrennwertkessel',
    siteName: 'Heizzentrale Lindenhof',
    dueDate: '2026-11-02',
    overdue: true,
    href: '/service/wartung?q=WPL-2026-0007',
  },
  {
    sourceType: 'maintenance_due',
    sourceId: todayId,
    equipmentLabel: 'Enthärtungsanlage, Speicher',
    siteName: 'Heizzentrale Lindenhof',
    dueDate: '2026-11-26',
    overdue: false,
    href: '/service/wartung?q=WPL-2026-0007',
  },
  {
    sourceType: 'maintenance_due',
    sourceId: lastLeadDayId,
    equipmentLabel: 'Wartungsplan WPL-2026-0007',
    siteName: null,
    dueDate: '2026-12-10',
    overdue: false,
    href: '/service/wartung?q=WPL-2026-0007',
  },
]);

// Admin with a cookie naming a foreign organization still reads only organization A.
world.rpcCalls = [];
signInAs(world, 'admin');
world.activeOrganizationCookie = ORGANIZATION_B;
assert.deepEqual(
  (await tasksOfCaller()).map((task) => task.sourceId),
  [overdueId, todayId, lastLeadDayId],
);
assert.deepEqual(
  world.rpcCalls.map((call) => call.args.p_organization_id),
  [ORGANIZATION_A],
  'the set is read for the caller’s own organization only',
);

// Increasing the organization window changes the real derivation in the same single RPC.
lookaheadDays = 30;
assert.deepEqual(
  (await tasksOfCaller()).map((task) => task.sourceId),
  [overdueId, todayId, lastLeadDayId, beyondLeadId],
);
lookaheadDays = 14;

// The office of organization B sees its own item only.
signInAs(world, 'buero', ORGANIZATION_B);
assert.deepEqual(
  (await tasksOfCaller()).map((task) => task.sourceId),
  [foreignId],
);

// A field worker plans no maintenance: no task, and their read asks for no office set.
signInAs(world, 'employee');
world.rpcCalls = [];
assert.deepEqual(await tasksOfCaller(), []);
assert.deepEqual(
  world.rpcCalls.map((call) => call.args.p_is_office),
  [false],
  'a field worker reads no office set',
);

// An unused legacy array may overflow without failing the configured window.
signInAs(world, 'buero');
legacyOverflow = true;
assert.equal((await tasksOfCaller()).length, 3);
legacyOverflow = false;

// One row more than the cap is an overflow: the derivation fails instead of showing a shortened list.
setsByOrganization.set(
  ORGANIZATION_A,
  Array.from({ length: LIST_ROW_CAP + 1 }, (_, index) =>
    due(`87000000-0000-4000-8000-${String(100000 + index).padStart(12, '0')}`, '2026-11-20'),
  ),
);
signInAs(world, 'buero');
assert.deepEqual(await derivedForCaller(), { tasks: [], failed: true });
