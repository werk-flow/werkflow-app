// The board GET (P1-24a): the actual route, reader and auth resolver run below
// over isolated framework and provider seams. Proves the denial of outsiders,
// the organization check, the bounded window, and that an employee receives
// exactly their own row, targets and dispatch states.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { z } from 'zod';
import type { CalendarBoardInput } from '@/lib/calendar/board-actions';
import { indexBoardPeople, rowOwnsJob, unavailableAssignees } from '@/lib/calendar/board-model';
import { checkPersonDay } from '@/lib/calendar/refusal-checks';
import { calendarBoardResponseSchema } from '@/lib/calendar/window-response';
import type { CalendarJob } from '@/lib/jobs/types';
import { createInMemoryAdmin } from './in-memory-admin';

const organizationId = '10000000-0000-4000-8000-000000000001';
const foreignOrg = '10000000-0000-4000-8000-000000000002';
let authenticated = true;
let memberships: Array<{ orgId: string; role: 'admin' | 'buero' | 'employee' }> = [
  { orgId: organizationId, role: 'admin' },
];
let activeCookie = organizationId;
let callerId = 'manager';
let targetReads = 0;
let dispatchReads = 0;
const input: CalendarBoardInput = { organizationId, fromDate: '2026-06-15', toDate: '2026-06-16' };

const employeeRecords = [
  {
    id: 'record-manager',
    user_id: 'manager',
    first_name: 'Lena',
    last_name: 'Hartmann',
    entry_date: null,
    exit_date: null,
    employee_earlier_employments: [],
    personnel_access_lifecycles: [],
  },
  {
    id: 'record-worker',
    user_id: 'worker',
    first_name: 'Sven',
    last_name: 'Neumann',
    entry_date: '2012-08-01',
    exit_date: null,
    employee_earlier_employments: [],
    personnel_access_lifecycles: [],
  },
  {
    id: 'record-no-login',
    user_id: null,
    first_name: 'Ohne',
    last_name: 'Login',
    entry_date: null,
    exit_date: null,
    employee_earlier_employments: [],
    personnel_access_lifecycles: [],
  },
];
// Left before the window, so the window's records read skips him; a visit of the window still names him.
const leaverRecord = {
  id: 'record-leaver',
  user_id: 'leaver',
  first_name: null,
  last_name: null,
  entry_date: '2020-04-01',
  exit_date: '2026-06-12',
  employee_earlier_employments: [],
  personnel_access_lifecycles: [
    {
      state: 'ended',
      state_effective_at: '2026-06-12T22:00:00.000Z',
      scheduled_state: null,
      scheduled_for: null,
    },
  ],
};
type FixtureRow = {
  user_id?: string | null;
  [column: string]: unknown;
};
const tables: Record<string, FixtureRow[]> = {
  employee_records: employeeRecords,
  profiles: [
    { id: 'manager', first_name: 'Lena', last_name: 'Hartmann' },
    { id: 'worker', first_name: 'Sven', last_name: 'Neumann' },
    { id: 'leaver', first_name: 'Erik', last_name: 'Lindner' },
  ],
  organization_members: [
    { user_id: 'manager', role: 'buero' },
    { user_id: 'worker', role: 'employee' },
  ],
  team_memberships: [{ employee_record_id: 'record-worker', team_id: 'team-heizung' }],
  planning_occurrences: [
    {
      id: 'occurrence-one',
      organization_id: organizationId,
      job_id: 'job-one',
      status: 'scheduled',
      time_kind: 'timed',
      start_at: '2026-06-15T06:00:00Z',
      end_at: '2026-06-15T08:00:00Z',
      assignments: [{ employee_record_id: 'record-worker' }, { employee_record_id: 'record-leaver' }],
    },
  ],
  job_material_lines: [{ job_id: 'job-one' }],
  teams: [{ id: 'team-heizung', name: 'Heizung' }],
};

mock.module('server-only', () => ({}));
mock.module('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: activeCookie }) }) }));
mock.module('next/cache', () => ({ unstable_cache: (read: unknown) => read }));
mock.module('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => ({
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      getUser: async () => ({ data: { user: authenticated ? { id: callerId } : null }, error: null }),
    },
  }),
}));
mock.module('@/lib/supabase/admin', () => ({
  createSupabaseAdminClient: () => ({
    // The board's one function call, list_planning_occurrences_in_period.
    rpc: createInMemoryAdmin(tables).rpc,
    from: (table: string) => {
      const filters: Array<[string, unknown]> = [];
      const query: Record<string, unknown> = {};
      const chain = () => query;
      for (const method of ['select', 'or', 'order', 'lte', 'gte', 'gt', 'limit', 'not', 'range', 'is'])
        query[method] = chain;
      query.in = (column: string, values: unknown[]) => {
        filters.push([column, values]);
        return query;
      };
      query.eq = (column: string, value: unknown) => {
        filters.push([column, value]);
        return query;
      };
      query.then = (resolve: (result: { error: null; data: unknown[] }) => void) => {
        let rows = tables[table] ?? [];
        // The membership resolver filters by one user id; the board reader by a user id list.
        if (
          table === 'organization_members' &&
          !filters.some(([column, value]) => column === 'user_id' && Array.isArray(value))
        ) {
          rows = memberships.map((member) => ({
            organization_id: member.orgId,
            user_id: callerId,
            role: member.role,
            joined_at: '2026-01-01',
            organizations: {
              id: member.orgId,
              name: 'Fixture company',
              unique_code: 'fixture',
              employee_records: [],
            },
          }));
        }
        // A read by record ids is the rowless assignees' read; the leaver exists only for it.
        if (table === 'employee_records' && filters.some(([column]) => column === 'id'))
          rows = [...employeeRecords, leaverRecord];
        for (const [column, value] of filters) {
          if (column === 'id' && Array.isArray(value)) rows = rows.filter((row) => value.includes(row.id));
          if (column === 'user_id' && !Array.isArray(value))
            rows = rows.filter((row) => row.user_id === value);
        }
        resolve({ error: null, data: rows });
      };
      return query;
    },
  }),
}));
mock.module('@/lib/planning/server', () => ({
  loadDailyTargetsByRecord: async (request: { employees: Array<{ id: string }>; dates: string[] }) => {
    targetReads++;
    const targetByEmployeeDate = new Map<string, unknown>();
    for (const { id: record } of request.employees) {
      for (const date of request.dates) {
        targetByEmployeeDate.set(`${record}:${date}`, {
          date,
          weekday: 0,
          targetMinutes: record === 'record-no-login' ? 0 : 480,
          baseTargetMinutes: 480,
          source: 'schedule',
          outsideEmployment: null,
          isHoliday: false,
          holidayName: null,
          isClosureDay: false,
          closureLabel: null,
          absence: record === 'record-no-login' ? { type: 'vacation', portion: 'full' } : null,
        });
      }
    }
    return {
      targetByEmployeeDate,
      pendingVacation: [
        {
          employee_record_id: 'record-worker',
          start_date: '2026-06-16',
          end_date: '2026-06-16',
          day_portion: 'full',
        },
      ],
    };
  },
}));
mock.module('@/lib/dispatch/server', () => ({
  loadOccurrenceDispatchStates: async (_admin: unknown, _orgId: string, occurrenceIds: string[]) => {
    dispatchReads++;
    return occurrenceIds.flatMap((occurrenceId) => [
      { occurrenceId, employeeRecordId: 'record-worker', state: 'bestaetigt' },
      { occurrenceId, employeeRecordId: 'record-manager', state: 'ausstehend' },
    ]);
  },
}));

const { GET } = await import('@/app/api/calendar-board/route');
const request = (values: CalendarBoardInput = input): Request =>
  new Request(`http://localhost/api/calendar-board?${new URLSearchParams(values)}`);
async function check(response: Response, status: number): Promise<unknown> {
  assert.equal(response.status, status);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  return response.json();
}
// Only what the checks below read. Loose, so a key the board must not send still fails their exact comparisons.
const boardSchema = z.looseObject({
  rows: z.array(
    z.looseObject({
      employeeRecordId: z.string(),
      hasLogin: z.boolean(),
      teamName: z.string().nullable(),
      role: z.string().nullable(),
    }),
  ),
  days: z.array(
    z.looseObject({
      employeeRecordId: z.string(),
      date: z.string(),
      pendingVacation: z.boolean(),
      absence: z.unknown(),
    }),
  ),
  dispatch: z.array(z.unknown()),
  rowlessAssignees: z.array(z.unknown()),
});

authenticated = false;
assert.deepEqual(await check(await GET(request()), 401), { success: false, error: 'not_authenticated' });
authenticated = true;
memberships = [];
assert.deepEqual(await check(await GET(request()), 403), { success: false, error: 'no_active_org' });
memberships = [{ orgId: organizationId, role: 'admin' }];
activeCookie = foreignOrg;
assert.deepEqual(await check(await GET(request({ ...input, organizationId: foreignOrg })), 403), {
  success: false,
  error: 'organization_changed',
});
activeCookie = organizationId;
for (const invalid of [
  { ...input, fromDate: '2026-02-30' },
  { ...input, toDate: '2024-01-01' },
  { ...input, toDate: '2028-01-01' },
]) {
  assert.deepEqual(await check(await GET(request(invalid)), 400), { success: false, error: 'invalid_input' });
}
assert.deepEqual(await check(await GET(new Request('http://localhost/api/calendar-board')), 400), {
  success: false,
  error: 'invalid_input',
});
assert.equal(targetReads, 0, 'no target read before authorization and validation pass');

// A manager sees every record, the team of the window start, login state, pending vacation and every dispatch state.
const managerBoard = boardSchema.parse(await check(await GET(request()), 200));
assert.equal(managerBoard.success, true);
const { rows, days } = managerBoard;
assert.deepEqual(
  rows.map((row) => row.employeeRecordId),
  ['record-manager', 'record-worker', 'record-no-login'],
);
assert.deepEqual(
  rows.map((row) => [row.hasLogin, row.teamName, row.role]),
  [
    [true, null, 'buero'],
    [true, 'Heizung', 'employee'],
    [false, null, null],
  ],
);
assert.equal(days.length, 6);
assert.deepEqual(
  days.find((day) => day.employeeRecordId === 'record-worker' && day.date === '2026-06-16')?.pendingVacation,
  true,
);
assert.deepEqual(days.find((day) => day.employeeRecordId === 'record-no-login')?.absence, {
  type: 'vacation',
  portion: 'full',
});
assert.equal(managerBoard.dispatch.length, 2);
assert.deepEqual(managerBoard.materialDemandJobIds, ['job-one']);
// A visit names a person who left before the window: the manager learns who and since when.
assert.deepEqual(managerBoard.rowlessAssignees, [
  {
    employeeRecordId: 'record-leaver',
    userId: 'leaver',
    displayName: 'Erik Lindner',
    entryDate: '2020-04-01',
    exitDate: '2026-06-12',
    accessEndDate: '2026-06-13',
  },
]);

// Two people came back in July. The window shows the one whose earlier employment reaches into it,
// with that employment's dates, and gives the browser nothing about the other one.
const returned = (id: string, lastDay: string) => ({
  ...leaverRecord,
  id,
  user_id: null,
  first_name: 'Rita',
  last_name: id,
  entry_date: '2026-07-06',
  exit_date: null,
  employee_earlier_employments: [{ first_day: '2020-04-01', last_day: lastDay }],
  personnel_access_lifecycles: [],
});
tables.employee_records = [
  ...employeeRecords,
  returned('record-returned', '2026-06-15'),
  returned('record-away', '2026-05-31'),
];
const returnedBoard = boardSchema.parse(await check(await GET(request()), 200));
// With the exit and the return in one window, a visit between them has nobody who can work it: it
// lies in „Ohne Zuweisung“ with its warning, and no visit can be dropped onto that day.
tables.employee_records = [...employeeRecords, returned('record-returned', '2026-06-12')];
const gapDate = '2026-06-22';
const gapBoard = calendarBoardResponseSchema.parse(
  await check(await GET(request({ ...input, fromDate: '2026-06-08', toDate: '2026-07-12' })), 200),
);
tables.employee_records = employeeRecords;
assert.ok(gapBoard.success);
const gapRow = gapBoard.rows.find((row) => row.employeeRecordId === 'record-returned') ?? null;
const gapPeople = indexBoardPeople(gapBoard.rows, gapBoard.rowlessAssignees);
const gapVisit: CalendarJob = {
  id: 'job-gap',
  occurrenceId: 'occurrence-gap',
  title: 'Wartung Heizung',
  jobNumber: 'AUF-1',
  status: 'nicht_bearbeitet',
  executionState: null,
  priority: 'mittel',
  plannedDate: gapDate,
  plannedTime: '09:00',
  estimatedDurationMinutes: 60,
  plannedWorkingMinutes: null,
  location: 'Berlin',
  clientName: 'Müller GmbH',
  clientAddress: null,
  projectName: null,
  projectNumber: null,
  assignedUserIds: [],
  assignedEmployeeRecordIds: ['record-returned'],
};
assert.deepEqual([gapRow?.entryDate, gapRow?.exitDate], ['2026-07-06', null]);
assert.deepEqual(
  unavailableAssignees(gapVisit, gapPeople).map((assignee) => assignee.reason),
  ['before_entry'],
);
assert.ok(rowOwnsJob({ key: 'unassigned', kind: 'unassigned', row: null }, gapVisit, gapPeople));
assert.equal(
  checkPersonDay({ row: gapRow, day: undefined, date: gapDate, allowWarnings: true }).ok,
  false,
  'a visit can be dropped onto a day between the exit and the return',
);

assert.deepEqual(
  returnedBoard.rows
    .slice(3)
    .map((row) => [row.employeeRecordId, row.entryDate, row.exitDate, row.employment]),
  [['record-returned', '2020-04-01', '2026-06-15', undefined]],
);
assert.ok(!JSON.stringify(returnedBoard).includes('record-away'));

// An employee receives exactly their own row, their own targets and their own dispatch states.
memberships = [{ orgId: organizationId, role: 'employee' }];
callerId = 'worker';
const employeeBoard = boardSchema.parse(await check(await GET(request()), 200));
assert.deepEqual(
  employeeBoard.rows.map((row) => row.employeeRecordId),
  ['record-worker'],
);
assert.deepEqual([...new Set(employeeBoard.days.map((day) => day.employeeRecordId))], ['record-worker']);
assert.deepEqual(employeeBoard.dispatch, [
  { occurrenceId: 'occurrence-one', employeeRecordId: 'record-worker', state: 'bestaetigt' },
]);
assert.deepEqual(employeeBoard.rowlessAssignees, []);
assert.equal(dispatchReads, 4);

// A member without an employee record sees nothing, not a failure.
callerId = 'stranger';
const strangerBoard = await check(await GET(request()), 200);
assert.deepEqual(strangerBoard, {
  success: true,
  rows: [],
  days: [],
  dispatch: [],
  materialDemandJobIds: [],
  rowlessAssignees: [],
});
console.info('calendar-board-http fixture passed');
