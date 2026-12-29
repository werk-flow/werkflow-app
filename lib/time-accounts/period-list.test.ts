import { expect, mock, test } from 'bun:test';
import { EMPTY_HOLIDAY_CALENDAR } from '@/lib/personnel/targets';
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

const earlier = { id: 'a', decided_at: '2026-07-28T10:00:00Z' };
const later = { id: 'b', decided_at: '2026-07-29T10:00:00Z' };
const clockFinding = {
  ...finding,
  severity: 'close_blocked',
  finding_kind: 'open_session',
  employee_record_id: session.employee_record_id,
  session_start: session.started_at,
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
  let isManagerOrAbove = true;
  let responsibilityReadFailed = false;
  mock.module('./access', () => ({
    requireAuth: async () => ({
      orgId: organization_id,
      userId: isManagerOrAbove ? 'office' : 'approver',
      isManagerOrAbove,
    }),
    readTimeAccountManagement: async () => ({ success: true, canManage: true }),
  }));
  mock.module('@/lib/supabase/admin', () => ({
    createSupabaseAdminClient: () => createInMemoryAdmin(tables),
  }));
  const responsibilities = await import('@/lib/responsibilities/server');
  mock.module('@/lib/responsibilities/server', () => ({
    ...responsibilities,
    loadResponsibilityRuntimeState: async () => (responsibilityReadFailed ? null : {}),
    findEffectiveResponsibilityHolder: (
      _state: unknown,
      input: { actorUserId: string; responsibility: string },
    ) => (input.actorUserId === 'approver' && input.responsibility === 'time_approval' ? {} : null),
  }));
  const cached = await import('@/lib/data/cached');
  mock.module('@/lib/data/cached', () => ({
    ...cached,
    getCachedOrganizationCalendar: async () => EMPTY_HOLIDAY_CALENDAR,
  }));
  mock.module('./period-school-minutes', () => ({ readPeriodSchoolMinutes: async () => new Map() }));
  const { getTimePeriods, getTimePeriodDetail } = await import('./queries');

  async function list(rows: InMemoryTables) {
    tables = { time_periods: [july], ...rows };
    const result = await getTimePeriods();
    if (!result.success) throw new Error(result.error);
    return result.data;
  }

  test('the latest approval clears the blocker, with the smaller id first on a tie', async () => {
    const approval = { ...later, decision: 'approved' };
    const rejection = { ...earlier, decision: 'rejected' };
    for (const decisions of [
      [rejection, approval],
      [{ ...rejection, decided_at: later.decided_at, id: 'c' }, approval],
    ]) {
      const periods = await list({ time_period_findings: [{ ...finding, decisions }] });
      expect(periods[0]).toMatchObject({ findingCount: 1, blockingCount: 0 });
    }
  });

  test('unanswered and rejected approvals block the close', async () => {
    const periods = await list({
      time_period_findings: [
        { ...finding, decisions: [] },
        {
          ...finding,
          decisions: [
            { ...earlier, decision: 'approved' },
            { ...later, decision: 'rejected' },
          ],
        },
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

  test('a stopped clock and a new running clock of the same employee both count', async () => {
    const periods = await list({
      time_period_findings: [{ ...clockFinding, session_start: '2026-07-31T12:00:00Z' }],
      time_sessions: [session],
    });
    expect(periods[0]).toMatchObject({ findingCount: 2, blockingCount: 2 });
  });

  test('only the same employee and start instant count once, including equivalent offsets', async () => {
    for (const finding_kind of ['open_session', 'recovery_session']) {
      const periods = await list({
        time_period_findings: [
          { ...clockFinding, finding_kind, session_start: '2026-07-31T21:59:59.999+00:00' },
        ],
        time_sessions: [session],
      });
      expect(periods[0]).toMatchObject({ findingCount: 1, blockingCount: 1 });
    }
  });

  test('a different employee, unreadable start or distinct microsecond hides no clock', async () => {
    for (const stored of [
      { ...clockFinding, employee_record_id: 'second' },
      { ...clockFinding, session_start: null },
      { ...clockFinding, session_start: 'invalid' },
      { ...clockFinding, session_start: '2026-07-31T21:59:59.999001Z' },
    ]) {
      const periods = await list({ time_period_findings: [stored], time_sessions: [session] });
      expect(periods[0]).toMatchObject({ findingCount: 2, blockingCount: 2 });
    }
  });

  test('the period list continues beyond the first database page', async () => {
    const rows = Array.from({ length: ROW_PAGE_SIZE + 1 }, (_, id) => ({ ...july, id: String(id) }));
    const periods = await list({ time_periods: rows });
    expect(periods.length).toBe(rows.length);
  });

  const period = '10760000-0000-4000-8000-000000000001';
  const month = { ...july, id: period, current_calculation_id: null, calculation: null };

  test('re-closing never promotes the earlier payroll ZIP, even when it is still ready', async () => {
    const file = {
      organization_id,
      period_id: period,
      state: 'ready',
      close_version_id: 'first',
      id: 'old',
      version: 1,
    };
    const current = { ...file, close_version_id: 'second', id: 'new', version: 2 };
    const read = async (close: string | null, files: (typeof file)[]) => {
      tables = {
        time_periods: [{ ...month, state: 'closed', current_close_version_id: close }],
        payroll_exports: files,
        'rpc:read_changes_after_close': [],
      };
      const detail = await getTimePeriodDetail(period);
      if (!detail.success || !detail.data) throw new Error('no detail');
      return detail.data;
    };
    const reopened = await read('second', [file]);
    expect(reopened.readyExportId).toBeNull();
    expect(reopened.exports.map((item) => item.id)).toEqual(['old']);
    expect((await read(null, [file])).readyExportId).toBeNull();
    // The in-memory admin keeps list rows in fixture order. Match the query's descending versions.
    const reclosed = await read('second', [
      { ...current, id: 'pending', version: 4, state: 'requested' },
      { ...current, id: 'latest', version: 3 },
      current,
      file,
    ]);
    expect(reclosed.readyExportId).toBe('latest');
    const oldFiles = Array.from({ length: ROW_PAGE_SIZE }, (_, i) => ({
      ...file,
      id: String(i),
      version: ROW_PAGE_SIZE + 2 - i,
    }));
    expect((await read('second', [...oldFiles, current])).readyExportId).toBe('new');
  });

  test('only the current time approver can close, and a failed lookup fails the month read', async () => {
    tables = { time_periods: [month] };
    try {
      isManagerOrAbove = true;
      expect(await getTimePeriodDetail(period)).toMatchObject({ success: true, data: { canClose: false } });
      isManagerOrAbove = false;
      expect(await getTimePeriodDetail(period)).toMatchObject({ success: true, data: { canClose: true } });
      responsibilityReadFailed = true;
      expect(await getTimePeriodDetail(period)).toEqual({ success: false, error: 'read_failed' });
    } finally {
      responsibilityReadFailed = false;
      isManagerOrAbove = true;
    }
  });

  test('a closed month tells Admin and Büro whose changes it misses, and an approver nothing', async () => {
    const rows: InMemoryTables = {
      time_periods: [{ ...month, state: 'closed', close: { version: 1 } }],
      employee_records: [
        {
          organization_id,
          id: 'worker',
          user_id: null,
          first_name: 'Max',
          last_name: 'Mustermann',
          entry_date: null,
          exit_date: null,
          employee_earlier_employments: [],
        },
      ],
      // Friday the 31st was stored without a target; by the corrected Wochenplan it has one.
      work_schedules: [
        {
          id: 'plan',
          organization_id,
          employee_record_id: 'worker',
          valid_from: '2026-07-31',
          friday_minutes: 480,
        },
      ],
      'rpc:read_changes_after_close': [
        {
          period_start_date: '2026-07-01',
          employee_record_id: 'worker',
          cause: 'schedule',
          change: {
            schedule_id: 'plan',
            before: { valid_from: '2026-07-31', day_minutes: [0, 0, 0, 0, 0, 0, 0] },
            after: { valid_from: '2026-07-31', day_minutes: [0, 0, 0, 0, 480, 0, 0] },
          },
        },
      ],
      'rpc:read_closed_month_days': [
        {
          period_start_date: '2026-07-01',
          employee_record_id: 'worker',
          days: ['2026-07-31'],
          target_minutes: [0],
          vacation_minutes: [0],
          sickness_minutes: [0],
        },
      ],
    };
    const told = async (office: boolean) => {
      isManagerOrAbove = office;
      const [listed] = await list(rows);
      const detail = await getTimePeriodDetail(period);
      if (!detail.success || !detail.data) throw new Error('no detail');
      return { count: listed?.findingCount, differences: detail.data.monthDifferences };
    };
    expect(await told(true)).toEqual({
      count: 1,
      differences: [
        {
          employeeRecordId: 'worker',
          employeeName: 'Max Mustermann',
          causes: [{ cause: 'schedule', ranges: [{ start: '2026-07-31', end: '2026-07-31' }] }],
        },
      ],
    });
    expect(await told(false)).toEqual({ count: 0, differences: undefined });
    isManagerOrAbove = true;
  });
}
