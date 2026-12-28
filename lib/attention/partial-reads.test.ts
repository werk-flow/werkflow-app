import { isJsonRecord } from '@/lib/supabase/json';
import { EMPTY_HOLIDAY_CALENDAR } from '@/lib/personnel/targets';
import { mock, expect, test, setSystemTime } from 'bun:test';
import { attentionSetsOf, emptyAttentionSets } from '@/lib/testing/fixtures/attention-first-sets';
import {
  installActionWorld,
  signInAs,
  ORGANIZATION_A as ORG,
  CALLER_ID as USER,
} from '@/lib/testing/fixtures/action-boundary-world';

const OWN_RECORD = '8d2e5b0a-3f4c-4e7d-9a1b-2c3d4e5f6071';

test('the dispatch fixture breaks ties within a millisecond by the greatest answer id', () => {
  const row = { employee_record_id: OWN_RECORD, revision_id: USER, dispatch_id: ORG };
  const rows: Record<string, Record<string, unknown>[]> = {
    employee_records: [{ id: OWN_RECORD, user_id: USER }],
    planning_dispatches: [{ id: ORG, status: 'active', current_revision_id: USER }],
    planning_dispatch_recipients: [row],
    planning_dispatch_acknowledgements: [
      { ...row, id: USER, created_at: '2026-01-01T10:00:00.001100Z', state: 'acknowledged' },
      { ...row, id: ORG, created_at: '2026-01-01T10:00:00.001900Z', state: 'challenged' },
    ],
  };
  expect(attentionSetsOf((table) => rows[table] ?? [], { p_user_id: USER }).dispatch_recipients).toEqual([]);
});

// The action world replaces the clients for this process only.
if (process.env.PARTIAL_ATTENTION_TEST === '1') {
  setSystemTime(new Date('2026-01-02T10:00:00Z'));
  const target = { organization_id: ORG, project_id: null };
  const jobRow = { ...target, id: ORG, title: 'Bad', job_number: 'A-1', project: null };
  const defect = { ...target, job_id: ORG, kind: 'defect', version: 2 };
  const artifact = { ...defect, id: USER, status: 'approved', current_revision_id: OWN_RECORD };
  const revision = {
    organization_id: ORG,
    created_by: USER,
    title: 'Rohr',
    revision_number: 2,
    kind: 'defect',
    visibility: 'internal_only',
  };
  const world = installActionWorld({
    jobs: [jobRow],
    job_assignments: [{ organization_id: ORG, job_id: ORG, user_id: USER }],
    work_artifacts: [artifact],
    work_artifact_revisions: [
      { ...revision, id: OWN_RECORD },
      { ...revision, id: USER },
      { ...revision, id: ORG, kind: 'change_work' },
    ],
  });
  const cached = await import('@/lib/data/cached');
  mock.module('@/lib/data/cached', () => ({
    ...cached,
    getCachedOrganizationCalendar: async () => EMPTY_HOLIDAY_CALENDAR,
  }));
  signInAs(world, 'admin');
  const { getAttentionCounts, getAttentionOverview, markAllAttentionNotificationsRead } = await import(
    './actions'
  );
  const sets = emptyAttentionSets(true);
  const approvals = sets.approvals;
  if (!isJsonRecord(approvals)) throw new Error('Office approvals missing');
  function answer(data: Record<string, unknown>) {
    world.rpc = ({ name }) =>
      name === 'read_work_lead_scope'
        ? { data: null, error: { message: 'unavailable' } }
        : { data: { ...sets, ...data }, error: null };
  }
  async function expectGap(name: string, tasks: object[]) {
    expect(await getAttentionOverview()).toMatchObject({
      success: false,
      error: 'load_failed',
      missingSets: [name],
      partialOverview: { tasks },
    });
    if (name !== 'own_requests')
      expect(await getAttentionCounts()).toEqual({ success: false, error: 'load_failed' });
  }
  const defects = Array.from({ length: 10_001 }, (_, i) => ({
    revision_id: i === 0 ? OWN_RECORD : `415f0000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    due_date: '2025-01-10',
    severity: 'low',
    state: 'open',
    responsible_employee_record_id: null,
  }));
  for (const [name, broken] of Object.entries({
    due_defects: { due_defects: defects },
    visit_reports: { visit_reports: null },
    handover_jobs: { approvals: { ...approvals, handover_jobs: null } },
    time_entries_wait: { approvals: { ...approvals, time_entries_wait: true } },
  })) {
    test(name, async () => {
      const extra = {
        ...jobRow,
        id: USER,
        job_id: ORG,
        price_status: 'disputed',
        job_title: 'Bad',
        project_number: null,
        project_name: null,
      };
      answer({ ...broken, order_extras: [extra] });
      world.failingTables.add('organization_responsibility_configurations');
      await expectGap(name, [{ sourceType: 'order_extra_open', sourceId: USER }]);
      if (name === 'time_entries_wait') return;
      expect(await markAllAttentionNotificationsRead()).toEqual({ success: false, error: 'load_failed' });
      expect(world.rpcCalls.every((call) => call.name === 'read_attention_first_sets')).toBe(true);
    });
  }
  test('corrections and due defects need no review holder and fail independently', async () => {
    world.failingTables.clear();
    const correction = { ...artifact, id: ORG, status: 'correction_requested', current_revision_id: USER };
    answer({ artifacts: [correction], due_defects: [defects[0]] });
    world.failingTables.add('organization_responsibility_configurations');
    const tasks = [{ sourceType: 'work_artifact_correction' }, { sourceType: 'work_defect_due' }];
    expect(await getAttentionOverview()).toMatchObject({ success: true, overview: { tasks } });
    world.failingTables.clear();
    world.failingTables.add('work_artifacts');
    await expectGap('due_defects', [{ sourceType: 'work_artifact_correction' }]);
    world.failingTables.clear();
    const submitted = {
      ...artifact,
      id: OWN_RECORD,
      kind: 'change_work',
      status: 'submitted',
      current_revision_id: ORG,
    };
    answer({ artifacts: [correction, submitted], due_defects: [defects[0]] });
    await expectGap('work_artifact_review', tasks);
  });

  test.each(['admin', 'buero', 'employee'] as const)(
    '%s keeps the same overview and counts when SQL omits obsolete defect revisions',
    async (role) => {
      world.failingTables.clear();
      signInAs(world, role);
      const read = async (history: number) => {
        const due = defects.slice(0, history + 1);
        world.rpc = () => ({
          data: { ...emptyAttentionSets(role !== 'employee'), due_defects: due },
          error: null,
        });
        return { page: await getAttentionOverview(), badge: await getAttentionCounts() };
      };
      const previous = await read(1800);
      expect(previous.page).toMatchObject({
        success: true,
        overview: { tasks: [{ sourceType: 'work_defect_due' }] },
      });
      expect(previous.badge).toMatchObject({ success: true, counts: { actionableCount: 1 } });
      expect(await read(0)).toEqual(previous);
    },
  );
  test('a project or personal request failure leaves the authorized job handover', async () => {
    world.failingTables.clear();
    signInAs(world, 'admin');
    const member = { organization_id: ORG, user_id: USER };
    world.tables.organization_members = [{ ...member, role: 'admin' }];
    world.tables.employee_records = [
      {
        ...member,
        id: OWN_RECORD,
        entry_date: null,
        exit_date: null,
        employee_earlier_employments: [],
        personnel_access_lifecycles: [],
        personnel_onboarding_requirements: [],
      },
    ];
    const finished = { execution_version: 2, updated_at: '2026-01-01T10:00:00Z' };
    const waiting = {
      ...approvals,
      handover_jobs: [{ ...jobRow, ...finished, actual_completion_date: null }],
      handover_candidates: [
        { project_id: OWN_RECORD, child_states: [{ execution_state: 'handed_over', status: 'fertig' }] },
      ],
      handover_projects: [
        {
          ...finished,
          id: USER,
          project_number: 'P-1',
          name: 'Umbau',
          execution_state_override: 'execution_complete',
          status_override: null,
          work_execution_events: [],
        },
      ],
    };
    answer({ approvals: waiting });
    const job = { targetType: 'job', sourceId: ORG };
    const both = [job, { targetType: 'project', sourceId: USER }];
    expect(await getAttentionOverview()).toMatchObject({ success: true, overview: { tasks: both } });
    world.failingTables.add('vacation_requests');
    await expectGap('own_requests', both);
    world.failingTables.clear();
    world.failingTables.add('projects');
    await expectGap('handover_candidates', both);
    const child = { ...waiting.handover_jobs[0], id: OWN_RECORD, project_id: USER };
    answer({ approvals: { ...approvals, handover_jobs: [...waiting.handover_jobs, child] } });
    await expectGap('handover_jobs', [job]);
    world.failingTables.clear();
    answer({ approvals: waiting });
    world.failingTables.add('jobs');
    await expectGap('handover_projects', [job]);
  });
} else {
  test('an overflowing or failed set names the gap and preserves the other tasks without clearing the badge or notices', async () => {
    const child = Bun.spawn([process.execPath, 'test', import.meta.path], {
      env: { ...process.env, PARTIAL_ATTENTION_TEST: '1' },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const [status, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    expect(status, `${stdout}\n${stderr}`).toBe(0);
    expect(stderr).toContain('10 pass');
  });
}
