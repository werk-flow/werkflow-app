// How often the calendar's two follow-up reads wait for the database after a
// save: the real window and board readers over the in-memory database. The
// memberships come with the identity check, the board's chains run side by
// side, a read that failed fails the board, and an employee's board still asks
// for nobody else's visits. A job with more material lines than one answer holds
// hides no other job's material.
import { spyOn } from 'bun:test';
import assert from 'node:assert/strict';
import { ROW_PAGE_SIZE } from '@/lib/supabase/query-batches';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
import { installRequestWaits } from './request-waits';

const id = (kind: number, index: number) =>
  `9d${kind}00000-0000-4000-8000-${String(index).padStart(12, '0')}`;
const [own, coworker, leaver] = [id(1, 1), id(1, 2), id(1, 3)];
const [coworkerUser, leaverUser] = [id(2, 2), id(2, 3)];
const [visit, coworkerVisit, job, team, dispatch, revision] = [
  id(3, 1),
  id(3, 2),
  id(4, 1),
  id(5, 1),
  id(6, 1),
  id(7, 1),
];
const inA = { organization_id: ORGANIZATION_A };

type Row = Record<string, unknown>;
const person = (recordId: string, userId: string, lastName: string, exitDate: string | null = null): Row => ({
  id: recordId,
  ...inA,
  user_id: userId,
  first_name: null,
  last_name: lastName,
  entry_date: '2020-01-01',
  exit_date: exitDate,
  employee_earlier_employments: [],
  personnel_access_lifecycles: [],
});
const visitOf = (visitId: string, people: string[]): Row => ({
  id: visitId,
  ...inA,
  job_id: job,
  status: 'scheduled',
  time_kind: 'timed',
  start_at: '2026-06-15T06:00:00.000Z',
  end_at: '2026-06-15T08:00:00.000Z',
  assignments: people.map((employeeRecordId) => ({
    employee_record_id: employeeRecordId,
    employee_records: { user_id: null },
  })),
  // The calendar window reads the visit's own columns too.
  series_id: null,
  series_lineage_id: null,
  entry_kind: 'job_visit',
  internal_type: null,
  is_exception: false,
  title: 'Heizung warten',
  description: null,
  location: null,
  start_date: null,
  end_date_exclusive: null,
  version: 1,
  job: null,
});
const seed = (): Record<string, Row[]> => ({
  // The leaver left before the window, so only a visit names them.
  employee_records: [
    person(own, CALLER_ID, 'Hartmann'),
    person(coworker, coworkerUser, 'Neumann'),
    person(leaver, leaverUser, 'Lindner', '2026-06-12'),
  ],
  // An apprentice: the targets read the school days too.
  employment_conditions: [
    {
      id: id(8, 1),
      ...inA,
      employee_record_id: own,
      valid_from: '2020-01-01',
      employment_type: 'ausbildung',
      weekly_hours: 40,
      vacation_days_per_year: 30,
    },
  ],
  team_memberships: [
    {
      id: id(8, 2),
      ...inA,
      team_id: team,
      employee_record_id: own,
      valid_from: '2020-01-01',
      valid_until: null,
    },
  ],
  teams: [{ id: team, ...inA, name: 'Heizung', dissolved_at: null }],
  planning_occurrences: [visitOf(visit, [own, leaver]), visitOf(coworkerVisit, [coworker])],
  planning_dispatches: [
    {
      id: dispatch,
      ...inA,
      occurrence_id: visit,
      job_id: job,
      status: 'active',
      current_revision_id: revision,
    },
  ],
  planning_dispatch_revisions: [
    {
      id: revision,
      ...inA,
      dispatch_id: dispatch,
      revision_number: 1,
      change_kind: 'initial',
      occurrence_id: visit,
      job_id: job,
      dispatch_note: null,
      created_at: '2026-06-01T08:00:00.000Z',
    },
  ],
  planning_dispatch_recipients: [{ id: id(8, 3), ...inA, revision_id: revision, employee_record_id: own }],
  job_material_lines: [{ id: id(8, 4), ...inA, job_id: job, planned_quantity: 2 }],
});

const world = installActionWorld(seed());
const waits = await installRequestWaits(world);
spyOn(console, 'error').mockImplementation(() => undefined);
const { getCalendarBoardContext } = await import('@/lib/calendar/board-actions');
const { getCalendarWindow } = await import('@/lib/calendar/actions');
const dates = { organizationId: ORGANIZATION_A, fromDate: '2026-06-15', toDate: '2026-06-21' };

/** Reads the board in a fresh world, with these requests failing. */
async function board(role: 'buero' | 'employee', failing: string[] = []) {
  signInAs(world, role);
  world.tables = seed();
  waits.reset();
  for (const name of failing) waits.failing.add(name);
  return { answer: await getCalendarBoardContext(dates), rounds: waits.rounds };
}

const BOARD_READS = [
  'employee_records',
  'rpc/list_planning_occurrences_in_period',
  'profiles',
  'organization_members',
  'team_memberships',
  'teams',
  'work_schedules',
  'employment_conditions',
  'vacation_requests',
  'sickness_reports',
  'school_days',
  'job_material_lines',
  'planning_dispatches',
  'planning_dispatch_revisions',
  'planning_dispatch_recipients',
  'planning_dispatch_acknowledgements',
];

// The office: rows, the team, the visit's dispatch state, and the person who left before the window.
const office = await board('buero');
assert.ok(office.answer.success);
assert.deepEqual(
  office.answer.rows.map((row) => [row.employeeRecordId, row.teamName]),
  [
    [own, 'Heizung'],
    [coworker, null],
  ],
);
assert.deepEqual(
  office.answer.dispatch.map((entry) => [entry.occurrenceId, entry.employeeRecordId]),
  [[visit, own]],
);
assert.deepEqual(office.answer.materialDemandJobIds, [job]);
assert.deepEqual(
  office.answer.rowlessAssignees.map((entry) => entry.employeeRecordId),
  [leaver],
);
assert.deepEqual([office.rounds.length, office.rounds.flat().length], [6, 24], JSON.stringify(office.rounds));
// The memberships came with the identity check; the visits wait for no record.
assert.deepEqual(office.rounds.slice(0, 2), [
  ['identity'],
  ['employee_records', 'rpc/list_planning_occurrences_in_period'],
]);

// An employee: their own row, and their record before any visit is asked for.
const field = await board('employee');
assert.ok(field.answer.success);
assert.deepEqual(
  field.answer.rows.map((row) => row.employeeRecordId),
  [own],
);
assert.deepEqual(field.answer.rowlessAssignees, []);
assert.equal(field.rounds.length, 7, JSON.stringify(field.rounds));
assert.deepEqual(field.rounds.slice(0, 2), [['identity'], ['employee_records']]);

// A read that failed fails the board; it never shows as an empty one.
for (const role of ['buero', 'employee'] as const)
  for (const read of BOARD_READS)
    assert.deepEqual(
      (await board(role, [read])).answer,
      { success: false, error: 'load_failed' },
      `${role} without ${read}`,
    );

// One job alone fills a whole answer with its lines, and the job after it still shows its material.
// A job whose line plans nothing shows none, nor does one whose line is another organization's.
const [secondJob, unplannedJob, foreignLineJob] = [id(4, 2), id(4, 3), id(4, 4)];
signInAs(world, 'buero');
waits.reset();
world.tables = {
  ...seed(),
  planning_occurrences: [job, secondJob, unplannedJob, foreignLineJob].map((jobId, index) => ({
    ...visitOf(id(3, index + 1), [own]),
    job_id: jobId,
  })),
  job_material_lines: [
    ...Array.from({ length: ROW_PAGE_SIZE + 100 }, () => ({ ...inA, job_id: job, planned_quantity: 1 })),
    { ...inA, job_id: secondJob, planned_quantity: 3 },
    { ...inA, job_id: unplannedJob, planned_quantity: 0 },
    { organization_id: ORGANIZATION_B, job_id: foreignLineJob, planned_quantity: 1 },
  ],
};
const crowded = await getCalendarBoardContext(dates);
assert.ok(crowded.success, 'a job with more lines than one answer holds does not fail the board');
assert.deepEqual(crowded.materialDemandJobIds, [job, secondJob], 'every job with planned material shows it');

/** Reads the calendar window in a fresh world, with these requests failing. */
async function calendarWindow(failing: string[] = []) {
  signInAs(world, 'buero');
  world.tables = seed();
  world.rpc = () => ({ data: [], error: null });
  waits.reset();
  for (const name of failing) waits.failing.add(name);
  const answer = await getCalendarWindow({
    ...dates,
    from: '2026-06-14T22:00:00.000Z',
    to: '2026-06-21T21:59:59.999Z',
  }).catch((error: unknown) => ({ success: false as const, error: String(error) }));
  return { answer, rounds: waits.rounds };
}

// The window: the memberships come with the identity check, then every reader starts at once.
const opened = await calendarWindow();
assert.ok(opened.answer.success, JSON.stringify(opened.answer));
assert.deepEqual(
  opened.answer.jobs.map((entry) => entry.id),
  [visit, coworkerVisit],
);
const WINDOW_READS = [
  'employee_records',
  'organization_closure_days',
  'organization_settings',
  'rpc/list_planning_occurrences_in_period',
  'rpc/read_time_correction_applications',
  'sickness_reports',
  'time_correction_requests',
  'time_entries',
  'vacation_requests',
];
assert.deepEqual(opened.rounds, [['identity'], WINDOW_READS, ['time_segments']]);
for (const read of [...WINDOW_READS, 'time_segments'])
  assert.equal((await calendarWindow([read])).answer.success, false, `the window without ${read}`);
