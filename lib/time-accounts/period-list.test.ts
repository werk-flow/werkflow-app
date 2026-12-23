import { expect, mock, test } from 'bun:test';
import { ROW_PAGE_SIZE } from '@/lib/supabase/query-batches';
import { createInMemoryAdmin, type InMemoryTables } from '@/lib/testing/fixtures/in-memory-admin';

const organization_id = 'company';
const july = {
  organization_id,
  id: 'july',
  period_start_date: '2026-07-01',
  period_end_date: '2026-07-31',
  state: 'prepared',
  current_calculation_id: 'calculation',
  calculation: { id: 'calculation', version: 2, results: [{ count: 4 }] },
};
const finding = {
  organization_id,
  calculation_id: 'calculation',
  severity: 'approval_required',
  finding_kind: 'positive_overtime',
};
const session = {
  organization_id,
  employee_record_id: 'worker',
  started_at: '2026-07-31T21:59:59.999Z',
  ended_at: null,
};

// Keep the reader's module mocks out of other unit files.
if (process.env.PERIOD_LIST_FIXTURE !== '1') {
  test('period list reads all months and counts exactly what prevents close', () => {
    const child = Bun.spawnSync([process.execPath, 'test', import.meta.path], {
      env: { ...process.env, PERIOD_LIST_FIXTURE: '1' },
    });
    expect(child.exitCode, child.stderr.toString()).toBe(0);
  });
} else {
  let tables: InMemoryTables = {};
  mock.module('./access', () => ({
    requireAuth: async () => ({ orgId: organization_id }),
    readTimeAccountManagement: async () => ({ success: true, canManage: true }),
  }));
  mock.module('@/lib/supabase/admin', () => ({
    createSupabaseAdminClient: () => createInMemoryAdmin(tables),
  }));
  const { getTimePeriods } = await import('./queries');

  async function list(rows: InMemoryTables) {
    tables = { time_periods: [july], ...rows };
    const result = await getTimePeriods();
    if (!result.success) throw new Error(result.error);
    return result.data;
  }

  test('an approved finding stays visible and no longer blocks the close', async () => {
    const periods = await list({
      time_period_findings: [{ ...finding, decisions: [{ decision: 'approved' }, { decision: 'rejected' }] }],
    });
    expect(periods[0]).toMatchObject({ findingCount: 1, blockingCount: 0 });
  });

  test('unanswered and rejected approvals block the close', async () => {
    const periods = await list({
      time_period_findings: [
        { ...finding, decisions: [] },
        { ...finding, decisions: [{ decision: 'rejected' }, { decision: 'approved' }] },
        { ...finding, severity: 'informational' },
        { ...finding, calculation_id: 'previous' },
      ],
    });
    expect(periods[0]).toMatchObject({
      findingCount: 3,
      blockingCount: 2,
      employeeCount: 4,
      calculationVersion: 2,
    });
  });

  test('the list counts a running clock once per affected month, before Berlin midnight only', async () => {
    const periods = await list({
      time_periods: [
        { ...july, id: 'august', period_end_date: '2026-08-31', state: 'reopened' },
        july,
        { ...july, id: 'june', period_end_date: '2026-06-30', state: 'closed', close: { version: 1 } },
      ],
      time_sessions: [
        { ...session, started_at: '2026-06-15T12:00:00.000Z' },
        { ...session, employee_record_id: 'just-before' },
        { ...session, employee_record_id: 'later', started_at: '2026-07-31T22:00:00.000Z' },
        { ...session, employee_record_id: 'done', ended_at: '2026-07-31T22:01:00.000Z' },
        { ...session, organization_id: 'foreign' },
      ],
    });
    expect(periods.map(({ findingCount, blockingCount }) => [findingCount, blockingCount])).toEqual([
      [3, 3],
      [2, 2],
      [0, 0],
    ]);
    expect(periods[2]?.closeVersion).toBe(1);
  });

  test('a stored session finding and its still running clock count once', async () => {
    for (const finding_kind of ['open_session', 'recovery_session']) {
      const periods = await list({
        time_period_findings: [
          { ...finding, finding_kind, severity: 'close_blocked', employee_record_id: 'worker' },
        ],
        time_sessions: [session, { ...session, employee_record_id: 'second' }],
      });
      expect(periods[0]).toMatchObject({ findingCount: 2, blockingCount: 2 });
    }
  });

  test('the period list continues beyond the first database page', async () => {
    const rows = Array.from({ length: ROW_PAGE_SIZE + 1 }, (_, id) => ({ ...july, id: String(id) }));
    const periods = await list({ time_periods: rows });
    expect(periods.length).toBe(rows.length);
  });
}
