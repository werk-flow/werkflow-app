// Actual time and vacation approval actions and the real Zeiterfassung page
// over the in-memory database, with the real responsibility resolution at
// action time: the page opens the time and leave approval surfaces (the
// pending entries and the correction review, the vacation requests) only for
// their holders; a holder never sees or decides an own entry or request (four
// eyes); a member who holds no approval sees no queue entry and is refused the
// decision; a substitute sees the delegated surface and approves inside the
// delegation, and is refused once it ended; a failed read of the
// responsibilities shows a load error, never a page without approvals; a
// holder who lost the responsibility is refused although an open card still
// shows the request; and a member of another organization reviews nothing.
// The vacation queue tells the approver that another absence
// overlaps, never which kind. Each refusal is checked against a holder who
// reaches the database function for the same entry or request.
import assert from 'node:assert/strict';
import { mock, setSystemTime } from 'bun:test';
import { addLocalDays } from '@werkflow/domain/berlin';
import { ID_BATCH_SIZE, LIST_ROW_CAP } from '@/lib/supabase/query-batches';
import type { ApproverVacationRequest } from '@/lib/vacation/actions';
import { EMPTY_HOLIDAY_CALENDAR } from '@/lib/personnel/targets';
import {
  calculateCalendarWorkBlocks,
  createSessionFromCalendarBlock,
} from '@/lib/time-tracking/calendar-blocks';
import { correctionFact } from '@/lib/testing/time-correction-arbitraries';
import {
  buildBreakPolicyHistoryEntry,
  currentBreakPolicy,
  getAutomaticBreakRanges,
  getDefaultTimeTrackingSettings,
} from '@/lib/time-tracking/settings';
import { ORGANIZATION_A, ORGANIZATION_B, signInAs, UNANSWERED_RPC } from './action-boundary-world';
import { seenRows } from './in-memory-admin';
import { installRequestWaits } from './request-waits';
import { field, installPageWorld, renderTree } from './page-render';

const adminId = '6d000000-0000-4000-8000-000000000001';
const bueroId = '6d000000-0000-4000-8000-000000000002';
const employeeId = '6d000000-0000-4000-8000-000000000003';
const adminRecordId = '6d000000-0000-4000-8000-000000000011';
const bueroRecordId = '6d000000-0000-4000-8000-000000000012';
const employeeRecordId = '6d000000-0000-4000-8000-000000000013';
const configurationId = '6d000000-0000-4000-8000-000000000021';
const delegationId = '6d000000-0000-4000-8000-000000000031';
const bueroRequestId = '6d000000-0000-4000-8000-000000000041';
const employeeRequestId = '6d000000-0000-4000-8000-000000000042';
const today = '2026-10-14';
setSystemTime(new Date(`${today}T10:00:00.000Z`));

type Role = 'admin' | 'buero' | 'employee';
type Responsibility = 'time_approval' | 'leave_approval';
const people = [
  { userId: adminId, recordId: adminRecordId, role: 'admin' },
  { userId: bueroId, recordId: bueroRecordId, role: 'buero' },
  { userId: employeeId, recordId: employeeRecordId, role: 'employee' },
] as const;

/** One pending manual submission of yesterday: a clock-in and a clock-out. */
const submission = (userId: string, index: number) =>
  (['clock_in', 'clock_out'] as const).map((entryType, offset) => ({
    id: `6d000000-0000-4000-8000-0000000001${index}${offset}`,
    organization_id: ORGANIZATION_A,
    user_id: userId,
    entry_type: entryType,
    status: 'pending',
    timestamp: `2026-10-13T0${6 + offset}:00:00.000Z`,
    updated_at: '2026-10-13T09:00:00.000Z',
    created_at: `2026-10-13T09:00:00.00${index}Z`,
    job_id: null,
    notes: null,
  }));
const [bueroIn, bueroOut] = submission(bueroId, 1);
const [employeeIn, employeeOut] = submission(employeeId, 2);
assert.ok(bueroIn && bueroOut && employeeIn && employeeOut);
const bueroEntries = [bueroIn.id, bueroOut.id];
const employeeEntries = [employeeIn.id, employeeOut.id];

const vacationRequest = (id: string, employeeRecordIdOfRequest: string) => ({
  id,
  organization_id: ORGANIZATION_A,
  employee_record_id: employeeRecordIdOfRequest,
  start_date: '2026-11-16',
  end_date: '2026-11-16',
  day_portion: 'full',
  status: 'pending',
  comment: null,
  created_at: '2026-10-13T09:00:00.000Z',
});

const world = await installPageWorld({
  organizations: [{ id: ORGANIZATION_A, admin_id: adminId }],
  organization_members: people.map(({ userId, role }, index) => ({
    id: `6d000000-0000-4000-8000-00000000005${index}`,
    organization_id: ORGANIZATION_A,
    user_id: userId,
    role,
  })),
  // The responsibility read embeds each record's access lifecycle and open access blockers.
  employee_records: people.map(({ userId, recordId }) => ({
    id: recordId,
    organization_id: ORGANIZATION_A,
    user_id: userId,
    first_name: 'Erika',
    last_name: 'Beispiel',
    entry_date: null,
    exit_date: null,
    employee_earlier_employments: [],
    personnel_access_lifecycles: [],
    personnel_onboarding_requirements: [],
  })),
  profiles: people.map(({ userId }) => ({ id: userId, first_name: 'Erika', last_name: 'Beispiel' })),
  time_entries: [bueroIn, bueroOut, employeeIn, employeeOut],
  vacation_requests: [
    vacationRequest(bueroRequestId, bueroRecordId),
    vacationRequest(employeeRequestId, employeeRecordId),
  ],
  // The field worker is also reported sick on the requested day.
  sickness_reports: [
    {
      id: '6d000000-0000-4000-8000-000000000061',
      organization_id: ORGANIZATION_A,
      employee_record_id: employeeRecordId,
      absence_type: 'krankheit',
      start_date: '2026-11-16',
      end_date: '2026-11-16',
      day_portion: 'full',
      status: 'reported',
    },
  ],
});
const settings = getDefaultTimeTrackingSettings(ORGANIZATION_A);
// The vacation queue counts each request against the organization's holidays; it has none.
const cached = { ...(await import('@/lib/data/cached')) };
mock.module('@/lib/data/cached', () => ({
  ...cached,
  getCachedOrganizationCalendar: async () => EMPTY_HOLIDAY_CALENDAR,
  getCachedOrganizationSettings: async () => settings,
}));
const { default: ZeiterfassungPage } = await import('@/app/(app)/zeiterfassung/(page)/page');

/** Which approval surfaces the real Zeiterfassung page opens for the caller. */
async function approvalSurfaces(): Promise<{ time: unknown; leave: unknown }> {
  const tree = await renderTree(() =>
    ZeiterfassungPage({ searchParams: Promise.resolve({ tab: 'approvals' }) }),
  );
  const content = tree.find((element) => field(element, 'props', 'canApproveTime') !== undefined);
  assert.ok(content, 'the Zeiterfassung page rendered no content');
  return {
    time: field(content, 'props', 'canApproveTime'),
    leave: field(content, 'props', 'canApproveLeave'),
  };
}
// The decision function answers with the decided row; the database keeps it pending for the next case.
world.rpc = ({ name, args }) =>
  name === 'decide_vacation_request'
    ? {
        data: {
          ...world.tables.vacation_requests?.find((row) => row.id === args.p_request_id),
          status: 'rejected',
        },
        error: null,
      }
    : UNANSWERED_RPC;
const { getPendingSessions, getPendingSessionDetails, reviewEntries } = await import(
  '@/lib/time-tracking/review-actions'
);
const { decideVacationRequest, getPendingVacationRequestsForApprover, getDecidableApprovedVacationRequests } =
  await import('@/lib/vacation/actions');

function actAs(userId: string, role: Role, organizationId = ORGANIZATION_A): void {
  signInAs(world, role, organizationId);
  world.callerId = userId;
}

function selectHolders(responsibility: Responsibility, recordIds: readonly string[]): void {
  world.tables.organization_responsibility_configurations = [
    {
      id: configurationId,
      organization_id: ORGANIZATION_A,
      responsibility,
      mode: 'selected',
      effective_from: '2026-01-01T00:00:00.000Z',
      created_by: adminId,
      created_at: '2026-01-01T00:00:00.000Z',
    },
  ];
  world.tables.organization_responsibility_assignments = recordIds.map((recordId, index) => ({
    id: `6d000000-0000-4000-8000-00000000002${index + 2}`,
    organization_id: ORGANIZATION_A,
    configuration_id: configurationId,
    employee_record_id: recordId,
    source: 'direct',
    role_snapshot: null,
    created_at: '2026-01-01T00:00:00.000Z',
  }));
}

function roleDefaults(): void {
  world.tables.organization_responsibility_configurations = [];
  world.tables.organization_responsibility_assignments = [];
  world.tables.organization_responsibility_delegations = [];
}

/** Asserts the decision wrote through its database function once, or the refusal and no write. */
async function expectDecision(
  decide: () => Promise<unknown>,
  functionName: string,
  expected: 'decided' | string,
): Promise<void> {
  world.rpcCalls.length = 0;
  const result = await decide();
  // A review of time also reads the days it would count on, beside the responsibility.
  const written = world.rpcCalls.map(({ name }) => name).filter((name) => !name.startsWith('read_'));
  if (expected === 'decided') {
    assert.equal(field(result, 'success'), true, `the holder was refused: ${JSON.stringify(result)}`);
    assert.deepEqual(written, [functionName]);
  } else {
    assert.deepEqual(result, { success: false, error: expected });
    assert.deepEqual(written, [], `${expected}: a refused decision reached the database`);
  }
}

const review = (entryIds: string[], expected: string) =>
  expectDecision(
    () => reviewEntries(seenRows(world.tables.time_entries ?? [], entryIds), 'approved'),
    'review_seen_time_entries',
    expected,
  );
const decideVacation = (requestId: string, expected: string) =>
  expectDecision(
    () => decideVacationRequest({ requestId, decision: 'reject', comment: 'Betriebsurlaub' }),
    'decide_vacation_request',
    expected,
  );

/** The users whose sessions the caller's time approval queue lists. */
async function queuedTimeUsers(): Promise<string[]> {
  const result = await getPendingSessions();
  assert.ok(result.success, `the time queue failed: ${JSON.stringify(result)}`);
  return [...new Set(result.sessions.map((session) => session.userId))].sort();
}

/** The requests the caller's vacation queue lists. */
async function queuedVacationRequests() {
  const result = await getPendingVacationRequestsForApprover();
  assert.ok(result.success, `the vacation queue failed: ${JSON.stringify(result)}`);
  return result.requests;
}
const queuedRequestIds = async (): Promise<string[]> =>
  (await queuedVacationRequests()).map((entry) => entry.request.id).sort();

// Time approval by role default (A3-11): the field worker holds none; Büro
// never sees or approves its own entry, and the admin approves it.
actAs(employeeId, 'employee');
assert.deepEqual(await approvalSurfaces(), { time: false, leave: false });
assert.deepEqual(await queuedTimeUsers(), []);
await review(bueroEntries, 'not_responsible');
actAs(bueroId, 'buero');
assert.deepEqual(await approvalSurfaces(), { time: true, leave: true });
assert.deepEqual(await queuedTimeUsers(), [employeeId]);
await review(bueroEntries, 'self_approval_not_allowed');
actAs(adminId, 'admin');
assert.deepEqual(await queuedTimeUsers(), [bueroId, employeeId]);
await review(bueroEntries, 'decided');

// Whoever left the organization has no role in it: their entry waits, also for
// the admin, and so does the rest of the selection.
const memberships = world.tables.organization_members;
world.tables.organization_members = memberships?.filter((row) => row.user_id !== employeeId) ?? [];
await review(employeeEntries, 'target_not_found');
await review([...bueroEntries, ...employeeEntries], 'target_not_found');
assert.deepEqual(await queuedTimeUsers(), [bueroId]);
actAs(bueroId, 'buero');
assert.deepEqual(await queuedTimeUsers(), []);

// The role the person has now decides: Büro sees no entry of another Büro member.
world.tables.organization_members =
  memberships?.map((row) => (row.user_id === employeeId ? { ...row, role: 'buero' } : row)) ?? [];
assert.deepEqual(await queuedTimeUsers(), []);
actAs(adminId, 'admin');
assert.deepEqual(await queuedTimeUsers(), [bueroId, employeeId]);
world.tables.organization_members = memberships ?? [];

// An entry outside the caller's queue opens like one that is gone: for a member who approves no time,
// and for the admin when the entry belongs to another organization, also of a person who works in both.
// The same hours in the admin's own organization open.
const ownOrganizationEntries = world.tables.time_entries;
const hoursIn = (organizationId: string) =>
  submission(employeeId, 3).map((row) => ({ ...row, organization_id: organizationId }));
for (const [userId, role, organizationId, error] of [
  [employeeId, 'employee', ORGANIZATION_A, 'stale_version'],
  [adminId, 'admin', ORGANIZATION_B, 'stale_version'],
  [adminId, 'admin', ORGANIZATION_A, null],
] as const) {
  const entries = hoursIn(organizationId);
  world.tables.time_entries = entries;
  actAs(userId, role);
  const details = await getPendingSessionDetails(
    entries.map((row) => ({ id: row.id, version: row.updated_at })),
  );
  assert.equal(details.success ? null : details.error, error, `${role}: entry of ${organizationId}`);
}
world.tables.time_entries = ownOrganizationEntries ?? [];

// Selected time approvers Admin and field worker (P1-05): the field worker
// approves Büro's entry but never their own; Büro, no longer a holder, sees
// nothing and is refused; the admin approves the field worker's entry.
selectHolders('time_approval', [adminRecordId, employeeRecordId]);
actAs(employeeId, 'employee');
assert.deepEqual(await approvalSurfaces(), { time: true, leave: false });
assert.deepEqual(await queuedTimeUsers(), [bueroId]);
await review(employeeEntries, 'self_approval_not_allowed');
await review(bueroEntries, 'decided');
actAs(bueroId, 'buero');
assert.deepEqual(await approvalSurfaces(), { time: false, leave: true });
assert.deepEqual(await queuedTimeUsers(), []);
await review(employeeEntries, 'not_responsible');
actAs(adminId, 'admin');
await review(employeeEntries, 'decided');

// A substitution (P1-05): the field worker substitutes the admin inside the
// window, and is refused at action time once it ended.
selectHolders('time_approval', [adminRecordId, bueroRecordId]);
const delegation = {
  id: delegationId,
  organization_id: ORGANIZATION_A,
  responsibility: 'time_approval',
  delegator_employee_record_id: adminRecordId,
  substitute_employee_record_id: employeeRecordId,
  valid_from: today,
  valid_until: '2026-10-15',
  revoked_from: null,
  // Every row has one; the revocation day is read from it.
  updated_at: `${today}T08:00:00.000Z`,
};
world.tables.organization_responsibility_delegations = [delegation];
actAs(employeeId, 'employee');
assert.deepEqual(await approvalSurfaces(), { time: true, leave: false });
// The page asks for the rights once: a later read that fails cannot hide the approvals.
const { failingTables } = world;
let delegationReads = 0;
world.failingTables = new (class extends Set<string> {
  override has(table: string): boolean {
    return table === 'organization_responsibility_delegations' && ++delegationReads > 1;
  }
})();
assert.deepEqual(await approvalSurfaces(), { time: true, leave: false });
assert.equal(delegationReads, 1);
world.failingTables = failingTables;
assert.deepEqual(await queuedTimeUsers(), [bueroId]);
// A substitute may open the submitted block, never the unrelated work on that day.
const selection = bueroEntries.map((id) => ({ id, version: bueroIn.updated_at }));
const originalEntries = world.tables.time_entries;
assert.ok(originalEntries);
// The calendar counts proposed work (07–09) toward the automatic break on the submission (10–15).
settings.breakMode = 'automatic';
world.tables.time_entries = [
  { ...bueroIn, timestamp: '2026-10-13T08:00:00.000Z' },
  { ...bueroOut, timestamp: '2026-10-13T13:00:00.000Z' },
];
const limited = await getPendingSessionDetails(selection);
assert.ok(limited.success);
assert.equal(limited.blocks.length, 1);
assert.deepEqual(limited.blocks[0]?.breaks, []);
assert.equal(limited.blocks[0]?.dayEntries, undefined);
assert.equal(limited.blocks[0]?.breakDayPosition, undefined);
assert.deepEqual(
  limited.blocks[0]?.sourceEntries?.map(({ id }) => id),
  bueroEntries,
);
const proposalId = '6d000000-0000-4000-8000-000000000144';
const subject = { employeeRecordId: bueroRecordId, userId: bueroId };
world.tables.time_correction_requests = [
  {
    id: proposalId,
    organization_id: ORGANIZATION_A,
    subject_user_id: bueroId,
    subject_employee_record_id: bueroRecordId,
    requested_by: bueroId,
    kind: 'add',
    status: 'submitted',
    updated_at: bueroIn.updated_at,
    current_revision: 1,
  },
];
world.tables.time_correction_request_revisions = [
  {
    organization_id: ORGANIZATION_A,
    request_id: proposalId,
    revision: 1,
    proposed_snapshot: {
      schemaVersion: 1,
      facts: [
        correctionFact('start', 'clock_in', Date.parse('2026-10-13T05:00:00Z'), subject),
        correctionFact('end', 'clock_out', Date.parse('2026-10-13T07:00:00Z'), subject),
      ],
    },
  },
];
assert.deepEqual(
  await getPendingSessionDetails(selection),
  limited,
  'a proposal reveals nothing to a delegate',
);
actAs(adminId, 'admin');
const card = await getPendingSessionDetails(selection);
assert.ok(card.success);
assert.equal(card.blocks.length, 1);
const [block] = card.blocks;
assert.ok(block?.clockIn && block.clockOut && block.durationMinutes);
assert.deepEqual(
  block.sourceEntries?.map(({ id }) => id),
  bueroEntries,
);
const breaks = getAutomaticBreakRanges(
  block.clockIn.timestamp,
  block.clockOut.timestamp,
  block.breakPolicy,
  block.breakDayPosition,
);
const rest = breaks.reduce(
  (sum, range) => sum + (range.breakEnd.getTime() - range.breakStart.getTime()) / 60_000,
  0,
);
assert.equal(
  block.durationMinutes - rest,
  270,
  'approval details count proposed work toward the automatic break',
);

// The submission ends at 15:00 Berlin. Only the proposed work crosses the 16:00 rule change.
const { getTimeEntries } = await import('@/lib/time-tracking/entry-read-actions');
world.tables.time_entries = [bueroIn, { ...bueroOut, timestamp: '2026-10-13T13:00:00.000Z' }];
const [revision] = world.tables.time_correction_request_revisions;
assert.ok(revision);
const proposed = [
  correctionFact('start', 'clock_in', Date.parse('2026-10-13T15:00:00Z'), subject),
  correctionFact('end', 'clock_out', Date.parse('2026-10-13T17:00:00Z'), subject),
];
revision.proposed_snapshot = { schemaVersion: 1, facts: proposed };
const day = await getTimeEntries({
  organizationId: ORGANIZATION_A,
  userId: bueroId,
  from: '2026-10-13T00:00:00Z',
  to: '2026-10-13T20:00:00Z',
});
assert.ok(day.success && day.provisionalEntries);
assert.equal(day.provisionalEntries.length, 2);
const [submitted] = calculateCalendarWorkBlocks([...day.entries, ...day.provisionalEntries]);
assert.ok(submitted && submitted.startEntry.id === bueroIn.id);
const requests = world.tables.time_correction_requests;
for (const [before, after, expected] of [
  ['manual', 'automatic', 390],
  ['automatic', 'manual', 420],
] as const) {
  settings.breakMode = after;
  settings.breakPolicyHistory = [
    buildBreakPolicyHistoryEntry({ ...settings, breakMode: before }, '2026-10-13T00:00:00Z'),
    buildBreakPolicyHistoryEntry(settings, '2026-10-13T14:00:00Z'),
  ];
  actAs(employeeId, 'employee');
  world.tables.time_correction_requests = [];
  const delegate = await getPendingSessionDetails(selection);
  assert.ok(delegate.success);
  assert.equal(delegate.blocks[0]?.breakPolicy?.breakMode, before);
  world.tables.time_correction_requests = requests;
  assert.deepEqual(await getPendingSessionDetails(selection), delegate);

  actAs(adminId, 'admin');
  const calendar = createSessionFromCalendarBlock(submitted, undefined, settings);
  const result = await getPendingSessionDetails(selection);
  assert.ok(result.success);
  const [detail] = result.blocks;
  assert.ok(detail?.durationMinutes && detail.breaks);
  const deducted = detail.breaks.reduce(
    (sum, { breakStart, breakEnd }) =>
      sum + (Date.parse(breakEnd?.timestamp ?? '') - Date.parse(breakStart.timestamp)) / 60_000,
    0,
  );
  const message = `approval follows the calendar from ${before} to ${after}`;
  assert.equal(detail.durationMinutes - deducted, expected, message);
  assert.equal(detail.breakPolicy?.breakMode, after);
  assert.deepEqual(detail.breaks, calendar.breaks, message);
  assert.equal(detail.durationMinutes, calendar.durationMinutes);
}
// Even a proposed break inside the submitted block must stay out of its editable boundaries.
proposed.unshift(
  correctionFact('pause', 'break_start', Date.parse('2026-10-13T10:00:00Z'), subject),
  correctionFact('resume', 'break_end', Date.parse('2026-10-13T10:15:00Z'), subject),
);
const withBreak = await getPendingSessionDetails(selection);
assert.ok(withBreak.success);
assert.deepEqual(withBreak.blocks[0]?.breaks, [], 'no proposed break is editable');
assert.deepEqual(withBreak.blocks[0]?.sourceEntries, day.entries);
settings.breakPolicyHistory = [];
world.tables.time_correction_requests = [];
world.tables.time_correction_request_revisions = [];
settings.breakMode = 'manual';
actAs(employeeId, 'employee');

// The submission closes one job and the next job closes it. Only the latter's time crosses the boundary.
const job = (id: string, title: string) => ({ id, title, organization_id: ORGANIZATION_A });
const before = job('6d000000-0000-4000-8000-000000000141', 'Bad');
const middle = job('6d000000-0000-4000-8000-000000000142', 'Heizung');
const after = job('6d000000-0000-4000-8000-000000000143', 'Küche');
world.tables.jobs = [before, middle, after];
const earlier = {
  ...bueroIn,
  id: '6d000000-0000-4000-8000-000000000130',
  status: 'approved',
  reviewed_by: adminId,
  job_id: before.id,
  timestamp: '2026-10-13T05:00:00.000Z',
};
const later = { ...earlier, id: bueroOut.id, job_id: after.id, timestamp: '2026-10-13T06:45:00.000Z' };
world.tables.time_entries = [earlier, { ...bueroIn, job_id: middle.id, is_manual: true }, later];
const submittedStart = selection.slice(0, 1);
const details = await getPendingSessionDetails(submittedStart);
const start = {
  id: bueroIn.id,
  userId: bueroId,
  organizationId: ORGANIZATION_A,
  entryType: 'clock_in',
  timestamp: bueroIn.timestamp,
  isManual: true,
  jobId: middle.id,
  status: 'pending',
  reviewedBy: null,
  reviewedAt: null,
  createdAt: bueroIn.created_at,
  updatedAt: bueroIn.updated_at,
};
assert.deepEqual(
  details,
  {
    success: true,
    blocks: [
      {
        clockIn: start,
        clockOut: null,
        boundaryAt: later.timestamp,
        sourceEntries: [start],
        jobId: middle.id,
        jobTitle: middle.title,
        calendarBlockId: `${start.id}-${middle.id}`,
        durationMinutes: 45,
        isOrphan: false,
        breaks: [],
        breakPolicy: currentBreakPolicy(getDefaultTimeTrackingSettings(ORGANIZATION_A)),
      },
    ],
  },
  'a delegate receives only the submitted block and the time it ended',
);
actAs(adminId, 'admin');
const full = await getPendingSessionDetails(submittedStart);
assert.ok(full.success);
assert.equal(full.blocks[0]?.clockOut?.id, later.id);
assert.equal(full.blocks[0]?.dayEntries?.length, 3);
actAs(employeeId, 'employee');
// A submitted break end at a job switch really belongs to both blocks.
const shared = {
  ...bueroIn,
  id: '6d000000-0000-4000-8000-000000000131',
  entry_type: 'break_end',
  timestamp: '2026-10-13T06:30:00.000Z',
  job_id: '6d000000-0000-4000-8000-000000000132',
};
world.tables.time_entries = [
  { ...bueroIn, status: 'approved' },
  { ...earlier, entry_type: 'break_start', timestamp: '2026-10-13T06:20:00.000Z' },
  shared,
  { ...bueroOut, status: 'approved' },
];
const switched = await getPendingSessionDetails([{ id: shared.id, version: shared.updated_at }]);
assert.ok(switched.success);
assert.deepEqual(
  switched.blocks.map((block) => block.clockIn?.id),
  [bueroIn.id, shared.id],
);
const [first, second] = switched.blocks;
assert.equal(first?.sharedBreakEndId, shared.id);
assert.equal(first?.clockOut?.jobId, null);
assert.equal(first?.breaks?.[0]?.breakEnd?.id, shared.id);
assert.equal(first?.breaks?.[0]?.breakEnd?.jobId, null);
assert.equal(second?.clockIn?.jobId, shared.job_id);
world.tables.time_entries = originalEntries;
await review(bueroEntries, 'decided');
world.tables.organization_responsibility_delegations = [{ ...delegation, responsibility: 'leave_approval' }];
assert.deepEqual(await approvalSurfaces(), { time: false, leave: true });
world.tables.organization_responsibility_delegations = [{ ...delegation, revoked_from: today }];
assert.deepEqual(await approvalSurfaces(), { time: false, leave: false });
await review(bueroEntries, 'not_responsible');
assert.equal((await getPendingSessionDetails(selection)).success, false);
assert.deepEqual(await queuedTimeUsers(), []);
world.tables.organization_responsibility_delegations = [
  { ...delegation, valid_from: '2026-10-01', valid_until: '2026-10-13' },
];
assert.deepEqual(await approvalSurfaces(), { time: false, leave: false });
await review(bueroEntries, 'not_responsible');

// Rights that could not be read are no missing rights: the page says so.
world.failingTables.add('organization_responsibility_delegations');
const failedPage = await renderTree(() =>
  ZeiterfassungPage({ searchParams: Promise.resolve({ tab: 'approvals' }) }),
);
world.failingTables.clear();
assert.ok(
  failedPage.some(
    (element) => field(element, 'props', 'title') === 'Die Zeiterfassung konnte nicht geladen werden',
  ),
);
assert.ok(!failedPage.some((element) => field(element, 'props', 'canApproveTime') !== undefined));

// Leave approval by role default (P1-06): Büro's own request never reaches
// Büro's queue and Büro cannot decide it; the admin decides it.
roleDefaults();
actAs(bueroId, 'buero');
assert.deepEqual(await queuedRequestIds(), [employeeRequestId]);
await decideVacation(bueroRequestId, 'self_approval_not_allowed');
actAs(employeeId, 'employee');
assert.deepEqual(await queuedRequestIds(), []);
await decideVacation(bueroRequestId, 'not_responsible');
actAs(adminId, 'admin');
await decideVacation(bueroRequestId, 'decided');

// The approver learns that another absence overlaps the request, never its kind (A4-R02).
const employeeEntry = (await queuedVacationRequests()).find(
  (entry) => entry.request.id === employeeRequestId,
);
assert.ok(employeeEntry, 'the admin does not see the field worker’s request');
assert.equal(employeeEntry.hasAbsenceOverlap, true);
assert.doesNotMatch(JSON.stringify(employeeEntry), /krankheit|sickness|absence_type/i);

// The owner narrows leave approval to the admin while Büro's card still shows
// the field worker's request: the decision is refused at action time (P1-06).
actAs(bueroId, 'buero');
assert.deepEqual(await queuedRequestIds(), [employeeRequestId]);
await decideVacation(employeeRequestId, 'decided');
selectHolders('leave_approval', [adminRecordId]);
await decideVacation(employeeRequestId, 'not_responsible');
assert.deepEqual(await queuedRequestIds(), []);
actAs(adminId, 'admin');
await decideVacation(employeeRequestId, 'decided');

// An admin of another organization decides nothing of this one.
actAs(adminId, 'admin', ORGANIZATION_B);
assert.equal((await getPendingSessionDetails(selection)).success, false);
await review(employeeEntries, 'entry_not_found');
await decideVacation(employeeRequestId, 'request_not_found');

const members = world.tables.organization_members ?? [];
const records = world.tables.employee_records ?? [];
const employee = records.find((record) => record.id === employeeRecordId);
assert.ok(employee);
const applicants = Array.from({ length: ID_BATCH_SIZE }, (_, i) => ({
  ...employee,
  id: `record-${i}`,
  user_id: `person-${i}`,
  entry_date: i === 0 ? '2026-11-19' : null,
  employee_earlier_employments: i === 0 ? [{ first_day: '2026-01-01', last_day: '2026-11-16' }] : [],
}));
function seedRequests(size: number) {
  const targets = applicants.slice(0, size);
  world.tables.employee_records = [...records, ...targets];
  const member = { organization_id: ORGANIZATION_A, role: 'employee' };
  const added = targets.map(({ user_id }) => ({ ...member, user_id }));
  world.tables.organization_members = [...members, ...added];
  const effective = { organization_id: ORGANIZATION_A, valid_from: '2026-01-01' };
  world.tables.employment_conditions = targets.map(({ id }, i) => ({
    ...effective,
    employee_record_id: id,
    employment_type: 'vollzeit',
    weekly_hours: 40,
    vacation_days_per_year: 25 + i,
  }));
  world.tables.work_schedules = [
    {
      ...effective,
      employee_record_id: 'record-1',
      monday_minutes: 480,
      tuesday_minutes: 480,
      wednesday_minutes: 0,
      thursday_minutes: 0,
      friday_minutes: 0,
    },
  ];
  world.tables.vacation_requests = targets
    .flatMap(({ id }, i) => [
      { ...vacationRequest(`pending-${i}`, id), end_date: '2026-11-20' },
      {
        ...vacationRequest(`approved-${i}`, id),
        start_date: i === 0 ? '2026-10-13' : '2026-10-12',
        end_date: '2026-10-13',
        status: 'approved',
        approved_days_by_year: { 2026: i === 0 ? 0.5 : 1 },
      },
    ])
    .reverse();
}

// Captured on the per-person reader. The first employee returns on Thursday
// after leaving on Monday. The second works Monday and Tuesday only.
async function checkVacationQueues() {
  const card = ({ request, totalDays, balance }: ApproverVacationRequest) => [request.id, totalDays, balance];
  const pending = await queuedVacationRequests();
  assert.deepEqual(pending.map(card), [
    [
      'pending-0',
      3,
      { year: 2026, entitlementDays: 25, takenDays: 0.5, pendingDays: 3, remainingDays: 24.5 },
    ],
    ['pending-1', 2, { year: 2026, entitlementDays: 26, takenDays: 1, pendingDays: 2, remainingDays: 25 }],
  ]);
  const approved = await getDecidableApprovedVacationRequests();
  assert.ok(approved.success);
  assert.deepEqual(approved.requests.map(card), [
    ['approved-1', 1, null],
    ['approved-0', 0.5, null],
  ]);
}

seedRequests(2);
roleDefaults();
for (const { userId, role, recordId } of people) {
  actAs(userId, role);
  if (role === 'employee') selectHolders('leave_approval', [recordId]);
  await checkVacationQueues();
}
selectHolders('leave_approval', [adminRecordId]);
world.tables.organization_responsibility_delegations = [{ ...delegation, responsibility: 'leave_approval' }];
await checkVacationQueues();
world.tables.organization_responsibility_delegations = [];
// A full batch can exceed one person's history limit. Every approval still counts.
actAs(adminId, 'admin');
seedRequests(applicants.length);
const history = world.tables.vacation_requests;
assert.ok(history);
const perPerson = LIST_ROW_CAP / applicants.length;
for (const { id } of applicants) {
  for (let i = 0; i < perPerson; i++) {
    const day = addLocalDays('2026-01-01', i);
    history.push({
      ...vacationRequest(`${id}-${i}`, id),
      start_date: day,
      end_date: day,
      status: 'approved',
      approved_days_by_year: { 2026: 1 },
    });
  }
}
const fullQueue = await queuedVacationRequests();
assert.equal(fullQueue.length, applicants.length);
assert.equal(fullQueue[0]?.balance?.takenDays, perPerson + 0.5);

// Keep the world's read_open_absences implementation under the request counter.
const { createSupabaseAdminClient } = await import('@/lib/supabase/admin');
const database = createSupabaseAdminClient();
world.rpc = async ({ name, args }) => {
  assert.equal(name, 'read_open_absences');
  const { data, error } = await database.rpc('read_open_absences', {
    p_organization_id: String(args.p_organization_id),
    p_today: String(args.p_today),
  });
  return { data, error };
};
const waits = await installRequestWaits(world);
const queues = [getPendingVacationRequestsForApprover, getDecidableApprovedVacationRequests];
for (const load of queues) {
  actAs(employeeId, 'employee');
  assert.deepEqual(await load(), { success: true, requests: [] });
  actAs(adminId, 'admin', ORGANIZATION_B);
  assert.deepEqual(await load(), { success: true, requests: [] });
  actAs(adminId, 'admin');
  let baseline;
  for (const size of [1, 5, 20]) {
    seedRequests(size);
    waits.reset();
    const result = await load();
    assert.ok(result.success);
    assert.equal(result.requests.length, size);
    const cost = { waits: waits.rounds.length, calls: waits.rounds.flat().length };
    baseline ??= cost;
    assert.deepEqual(cost, baseline, `${load.name} grew at ${size} people`);
  }
  waits.reset();
  waits.failing.add('organization_responsibility_delegations');
  assert.deepEqual(await load(), { success: false, error: 'responsibility_load_failed' });
  waits.reset();
}
for (const table of ['work_schedules', 'employment_conditions', 'vacation_requests']) {
  waits.reset();
  waits.failing.add(table);
  assert.deepEqual(await getPendingVacationRequestsForApprover(), { success: false, error: 'fetch_failed' });
}
