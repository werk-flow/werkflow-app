// Actual vacation actions over the in-memory database: a request of another
// organization is not found for a withdrawal, a decision or a cancellation,
// an employee withdraws no colleague's request and decides none, and the
// approver queues and the calendar read only the caller's organization (an
// employee's calendar only their own requests). A refused call writes nothing.
// An approval and a cancellation name the closed months that miss them. An
// approver outside the office gets an answer without them.
import assert from 'node:assert/strict';
import { mock, setSystemTime } from 'bun:test';
import { EMPTY_HOLIDAY_CALENDAR } from '@/lib/personnel/targets';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  type RpcOutcome,
  signInAs,
} from './action-boundary-world';
import { databaseSnapshot } from './workforce-boundary-support';

const ownRecordId = '83000000-0000-4000-8000-000000000001';
const colleagueRecordId = '83000000-0000-4000-8000-000000000002';
const foreignRecordId = '83000000-0000-4000-8000-000000000003';
const colleagueId = '83000000-0000-4000-8000-000000000004';
const foreignUserId = '83000000-0000-4000-8000-000000000005';
const ownRequestId = '83000000-0000-4000-8000-000000000011';
const colleagueRequestId = '83000000-0000-4000-8000-000000000012';
const foreignPendingId = '83000000-0000-4000-8000-000000000013';
const foreignApprovedId = '83000000-0000-4000-8000-000000000014';

// The calendar's default window moves with today, and this child process is out of reach of the test's clock.
setSystemTime(new Date('2026-11-02T10:00:00.000Z'));

const vacationRequest = (
  id: string,
  organizationId: string,
  employeeRecordId: string,
  status: 'pending' | 'approved',
) => ({
  id,
  organization_id: organizationId,
  employee_record_id: employeeRecordId,
  start_date: '2026-11-16',
  end_date: '2026-11-20',
  day_portion: 'full',
  status,
});
const world = installActionWorld({
  employee_records: [
    {
      id: ownRecordId,
      organization_id: ORGANIZATION_A,
      user_id: CALLER_ID,
      first_name: 'Eva',
      last_name: 'Eigen',
    },
    {
      id: colleagueRecordId,
      organization_id: ORGANIZATION_A,
      user_id: colleagueId,
      first_name: 'Kai',
      last_name: 'Kollege',
    },
    {
      id: foreignRecordId,
      organization_id: ORGANIZATION_B,
      user_id: foreignUserId,
      first_name: 'Frida',
      last_name: 'Fremd',
    },
  ],
  organization_members: [
    { organization_id: ORGANIZATION_A, user_id: CALLER_ID, role: 'employee' },
    { organization_id: ORGANIZATION_A, user_id: colleagueId, role: 'employee' },
    { organization_id: ORGANIZATION_B, user_id: foreignUserId, role: 'employee' },
  ],
  vacation_requests: [
    vacationRequest(ownRequestId, ORGANIZATION_A, ownRecordId, 'approved'),
    vacationRequest(colleagueRequestId, ORGANIZATION_A, colleagueRecordId, 'pending'),
    vacationRequest(foreignPendingId, ORGANIZATION_B, foreignRecordId, 'pending'),
    vacationRequest(foreignApprovedId, ORGANIZATION_B, foreignRecordId, 'approved'),
  ],
});
// An approval counts its days against the organization's holidays and closure days.
const cached = await import('@/lib/data/cached');
mock.module('@/lib/data/cached', () => ({
  ...cached,
  getCachedOrganizationCalendar: async () => EMPTY_HOLIDAY_CALENDAR,
}));
const {
  cancelApprovedVacationRequest,
  decideVacationRequest,
  getDecidableApprovedVacationRequests,
  getPendingVacationRequestsForApprover,
  withdrawVacationRequest,
} = await import('@/lib/vacation/actions');
const { getVacationCalendarEntries } = await import('@/lib/vacation/calendar-actions');

const initialDatabase = databaseSnapshot(world);
const requestNotFound = { success: false, error: 'request_not_found' };

// An employee withdraws no colleague's request, and decides none.
signInAs(world, 'employee');
assert.deepEqual(await withdrawVacationRequest({ requestId: colleagueRequestId }), {
  success: false,
  error: 'not_authorized',
});
assert.deepEqual(await decideVacationRequest({ requestId: colleagueRequestId, decision: 'approve' }), {
  success: false,
  error: 'not_responsible',
});

// An employee's calendar holds only their own requests.
const ownCalendar = await getVacationCalendarEntries();
assert.ok(ownCalendar.success);
assert.deepEqual(
  ownCalendar.entries.map((entry) => entry.id),
  [ownRequestId],
);

// A cookie naming another organization selects nothing there: the calendar stays the caller's own.
world.activeOrganizationCookie = ORGANIZATION_B;
const cookieCalendar = await getVacationCalendarEntries();
assert.ok(cookieCalendar.success);
assert.deepEqual(
  cookieCalendar.entries.map((entry) => entry.id),
  [ownRequestId],
);

// A caller without a membership reads no queue or calendar.
signInAs(world, null);
const noActiveOrganization = { success: false, error: 'no_active_org' };
assert.deepEqual(await getPendingVacationRequestsForApprover(), noActiveOrganization);
assert.deepEqual(await getDecidableApprovedVacationRequests(), noActiveOrganization);
assert.deepEqual(await getVacationCalendarEntries(), noActiveOrganization);

// An Admin of organization A reaches no request of organization B.
signInAs(world, 'admin');
assert.deepEqual(await withdrawVacationRequest({ requestId: foreignPendingId }), requestNotFound);
assert.deepEqual(
  await decideVacationRequest({ requestId: foreignPendingId, decision: 'approve' }),
  requestNotFound,
);
assert.deepEqual(
  await decideVacationRequest({ requestId: foreignPendingId, decision: 'reject', comment: 'Urlaubssperre' }),
  requestNotFound,
);
assert.deepEqual(
  await cancelApprovedVacationRequest({ requestId: foreignApprovedId, reason: 'Fremder Antrag' }),
  requestNotFound,
);
assert.equal(world.rpcCalls.length, 0);
assert.equal(databaseSnapshot(world), initialDatabase, 'no refused call may write');

// The manager calendar and queues never list a request of organization B.
const managerCalendar = await getVacationCalendarEntries();
assert.ok(managerCalendar.success);
assert.deepEqual(
  managerCalendar.entries.map((entry) => entry.id).sort(),
  [colleagueRequestId, ownRequestId].sort(),
);
const pending = await getPendingVacationRequestsForApprover();
assert.ok(pending.success);
assert.ok(pending.requests.every((entry) => entry.request.id !== foreignPendingId));
const approved = await getDecidableApprovedVacationRequests();
assert.ok(approved.success);
assert.ok(approved.requests.every((entry) => entry.request.id !== foreignApprovedId));
assert.equal(world.rpcCalls.length, 0);

// A decision names the closed months that miss the person's days; a rejected
// request never counted, so it asks for none, and a failed read stays a success.
// By default the organization's Admin decides.
world.tables.organization_members = [
  { organization_id: ORGANIZATION_A, user_id: CALLER_ID, role: 'admin' },
  { organization_id: ORGANIZATION_A, user_id: colleagueId, role: 'employee' },
];
for (const record of world.tables.employee_records ?? [])
  Object.assign(record, {
    entry_date: null,
    exit_date: null,
    employee_earlier_employments: [],
    personnel_access_lifecycles: [],
    personnel_onboarding_requirements: [],
  });
let months: RpcOutcome = {
  data: [
    {
      employee_record_id: colleagueRecordId,
      period_start_date: '2026-11-01',
      differing_dates: ['2026-11-16'],
    },
  ],
  error: null,
};
world.rpc = ({ name, args }) => {
  if (name === 'read_closed_months_missing_absences') return months;
  const saved = world.tables.vacation_requests?.find((row) => row.id === args.p_request_id);
  const decided = args.p_decision === 'reject' ? 'rejected' : 'approved';
  const status = name === 'cancel_approved_vacation_request' ? 'cancelled' : decided;
  return { data: { ...saved, status }, error: null };
};
const monthReads = () => {
  const reads = world.rpcCalls.filter((call) => call.name === 'read_closed_months_missing_absences');
  world.rpcCalls.length = 0;
  return reads.map((call) => call.args);
};
const colleagueRead = {
  p_organization_id: ORGANIZATION_A,
  p_employee_record_ids: [colleagueRecordId],
  p_first_date: '2026-11-16',
  p_last_date: '2026-11-20',
};
const expectMonths = (result: object, expected: string[] | null) => {
  assert.equal(Reflect.get(result, 'success'), true, JSON.stringify(result));
  assert.deepEqual(Reflect.get(result, 'closedMonths'), expected);
};
const decide = (decision: 'approve' | 'reject') =>
  decideVacationRequest({ requestId: colleagueRequestId, decision, comment: 'Betriebsurlaub' });
expectMonths(await decide('reject'), []);
assert.deepEqual(monthReads(), []);
expectMonths(await decide('approve'), ['2026-11-01']);
assert.deepEqual(monthReads(), [colleagueRead]);
const colleagueRequest = world.tables.vacation_requests?.find((row) => row.id === colleagueRequestId);
assert.ok(colleagueRequest);
colleagueRequest.status = 'approved';
const cancel = () => cancelApprovedVacationRequest({ requestId: colleagueRequestId, reason: 'Irrtum' });
expectMonths(await cancel(), ['2026-11-01']);
assert.deepEqual(monthReads(), [colleagueRead]);
months = { data: null, error: { code: '08006', message: 'connection failure' } };
expectMonths(await cancel(), null);
assert.deepEqual(monthReads(), [colleagueRead]);

// Whether a month misses the vacation depends on the person's sickness. Büro
// reads that; a field worker who holds the leave approval gets the same answer
// whatever the sickness is, without the months, and they are never asked for.
const configurationId = '83000000-0000-4000-8000-000000000021';
world.tables.organization_responsibility_configurations = [
  {
    id: configurationId,
    organization_id: ORGANIZATION_A,
    responsibility: 'leave_approval',
    mode: 'selected',
    effective_from: '2026-01-01T00:00:00.000Z',
    created_by: colleagueId,
    created_at: '2026-01-01T00:00:00.000Z',
  },
];
world.tables.organization_responsibility_assignments = [
  {
    id: '83000000-0000-4000-8000-000000000022',
    organization_id: ORGANIZATION_A,
    configuration_id: configurationId,
    employee_record_id: ownRecordId,
    source: 'direct',
    role_snapshot: null,
    created_at: '2026-01-01T00:00:00.000Z',
  },
];
const actAsApprover = (role: 'buero' | 'employee') => {
  world.tables.organization_members = [
    { organization_id: ORGANIZATION_A, user_id: CALLER_ID, role },
    { organization_id: ORGANIZATION_A, user_id: colleagueId, role: 'employee' },
  ];
  signInAs(world, role);
};
const november = {
  data: [
    {
      employee_record_id: colleagueRecordId,
      period_start_date: '2026-11-01',
      differing_dates: ['2026-11-16'],
    },
  ],
  error: null,
};
// The month closed with a full day of sickness keeps its numbers, any other day does not.
const answersOver = async (sickness: 'full' | 'half_day' | null) => {
  world.tables.sickness_reports =
    sickness === null
      ? []
      : [
          {
            id: '83000000-0000-4000-8000-000000000023',
            organization_id: ORGANIZATION_A,
            employee_record_id: colleagueRecordId,
            start_date: '2026-11-16',
            end_date: '2026-11-16',
            day_portion: sickness,
            status: 'reported',
          },
        ];
  months = sickness === 'full' ? { data: [], error: null } : november;
  colleagueRequest.status = 'pending';
  const approved = await decide('approve');
  const rejected = await decide('reject');
  colleagueRequest.status = 'approved';
  const cancelled = await cancel();
  return { approved, rejected, cancelled };
};
actAsApprover('employee');
const withoutSickness = await answersOver(null);
for (const answer of Object.values(withoutSickness)) {
  assert.equal(answer.success, true, JSON.stringify(answer));
  assert.equal('closedMonths' in answer, false);
}
assert.deepEqual(await answersOver('half_day'), withoutSickness);
assert.deepEqual(await answersOver('full'), withoutSickness);
assert.deepEqual(monthReads(), []);
actAsApprover('buero');
for (const [sickness, expected] of [
  [null, ['2026-11-01']],
  ['half_day', ['2026-11-01']],
  ['full', []],
] as const) {
  const { approved, rejected, cancelled } = await answersOver(sickness);
  expectMonths(approved, [...expected]);
  expectMonths(rejected, []);
  expectMonths(cancelled, [...expected]);
  assert.deepEqual(monthReads(), [colleagueRead, colleagueRead]);
}
