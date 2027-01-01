// How often moving, creating, rescheduling and cancelling a visit waits for the
// database, and that fewer waits keep every refusal and its order: the real
// planning actions over the in-memory database. Reads that start together must
// not let a later answer speak before an earlier refusal, and nothing is
// written before every check answered.
import { isJsonRecord } from '@/lib/supabase/json';
import { spyOn } from 'bun:test';
import assert from 'node:assert/strict';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
import { installRequestWaits } from './request-waits';

const id = (kind: number, index: number) =>
  `9c${kind}00000-0000-4000-8000-${String(index).padStart(12, '0')}`;
const [erik, mehmet, lena, leaver, stranger] = [id(1, 1), id(1, 2), id(1, 3), id(1, 4), id(1, 5)];
const [erikUser, mehmetUser, lenaUser, leaverUser, strangerUser] = [
  id(2, 1),
  id(2, 2),
  id(2, 3),
  id(2, 4),
  id(2, 5),
];
const [visit, otherVisit, foreignVisit, seriesVisit, laterSeriesVisit] = [
  id(3, 1),
  id(3, 2),
  id(3, 3),
  id(3, 4),
  id(3, 5),
];
const [job, series, team, capability] = [id(4, 1), id(5, 1), id(6, 1), id(7, 1)];
const inA = { organization_id: ORGANIZATION_A };

type Row = Record<string, unknown>;
const person = (recordId: string, userId: string, lastName: string, changes: Row = {}): Row => ({
  id: recordId,
  ...inA,
  user_id: userId,
  first_name: null,
  last_name: lastName,
  entry_date: '2020-01-01',
  exit_date: null,
  employee_earlier_employments: [],
  personnel_access_lifecycles: [],
  ...changes,
});
const timedVisit = (visitId: string, date: string, people: string[], changes: Row = {}): Row => ({
  id: visitId,
  ...inA,
  job_id: job,
  series_id: null,
  series_lineage_id: null,
  original_start_local: null,
  is_exception: false,
  status: 'scheduled',
  version: 3,
  time_kind: 'timed',
  start_at: `${date}T07:00:00.000Z`,
  end_at: `${date}T09:00:00.000Z`,
  start_date: null,
  end_date_exclusive: null,
  // As list_planning_occurrences_in_period names them.
  assignments: people.map((employeeRecordId) => ({ employee_record_id: employeeRecordId })),
  ...changes,
});
const assignment = (index: number, visitId: string, person: string, teamId: string | null = null): Row => ({
  id: id(8, index),
  ...inA,
  occurrence_id: visitId,
  employee_record_id: person,
  team_source_id: teamId,
});
const workdays = {
  monday_minutes: 480,
  tuesday_minutes: 480,
  wednesday_minutes: 480,
  thursday_minutes: 480,
  friday_minutes: 480,
  saturday_minutes: 0,
  sunday_minutes: 0,
};
const crew = [erik, mehmet, lena, leaver];
const personnel = (): Record<string, Row[]> => ({
  employee_records: [
    person(erik, erikUser, 'Lindner'),
    person(mehmet, mehmetUser, 'Aydın'),
    person(lena, lenaUser, 'Hartmann'),
    person(leaver, leaverUser, 'Neumann', { exit_date: '2099-10-30' }),
    person(stranger, strangerUser, 'Fremd', { organization_id: ORGANIZATION_B }),
  ],
  profiles: [{ id: erikUser, first_name: 'Erik', last_name: 'Lindner' }],
  work_schedules: crew.map((recordId, index) => ({
    id: id(9, index),
    ...inA,
    employee_record_id: recordId,
    valid_from: '2020-01-01',
    ...workdays,
  })),
  employment_conditions: crew.map((recordId, index) => ({
    id: id(9, 10 + index),
    ...inA,
    employee_record_id: recordId,
    valid_from: '2020-01-01',
    // An apprentice: the targets read the school days too, the longest chain of a move.
    employment_type: recordId === mehmet ? 'ausbildung' : 'vollzeit',
    weekly_hours: 40,
    vacation_days_per_year: 30,
  })),
  vacation_requests: [
    {
      id: id(9, 20),
      ...inA,
      employee_record_id: lena,
      status: 'approved',
      start_date: '2099-11-02',
      end_date: '2099-11-06',
      day_portion: 'full',
    },
  ],
  job_capability_requirements: [
    { id: id(9, 30), ...inA, job_id: job, capability_id: capability, require_confirmation: false },
  ],
  organization_capabilities: [
    {
      id: capability,
      ...inA,
      kind: 'certification',
      name: 'Gasschein',
      description: null,
      default_expiry_warning_days: 60,
      retired_at: null,
    },
  ],
  employee_capabilities: [
    {
      id: id(9, 40),
      ...inA,
      employee_record_id: erik,
      capability_id: capability,
      capability_kind: 'certification',
      valid_from: '2020-01-01',
      valid_until: null,
      issuer: null,
      renewal_due_date: null,
      confirmation_status: 'confirmed',
      evidence_state: 'received',
      operational_note: null,
      supersedes_id: null,
      superseded_at: null,
    },
  ],
  teams: [{ id: team, ...inA, name: 'Heizung' }],
  team_memberships: [
    {
      id: id(9, 50),
      ...inA,
      team_id: team,
      employee_record_id: mehmet,
      valid_from: '2020-01-01',
      valid_until: null,
    },
  ],
});
// Far ahead, so no visit has started whatever day the suite runs. 2099-11-04 is a Wednesday.
const visits = (): Record<string, Row[]> => ({
  planning_series: [
    {
      id: series,
      lineage_id: series,
      ...inA,
      entry_kind: 'job_visit',
      internal_type: null,
      job_id: job,
      title: null,
      description: null,
      location: null,
      time_kind: 'timed',
      starts_at_local: '2099-11-03T08:00',
      duration_minutes: 120,
      duration_days: null,
      recurrence_frequency: 'weekly',
      recurrence_interval: 1,
      weekdays: [1],
      month_day: null,
      occurrence_count: 3,
      segment_start_local: '2099-11-03T08:00',
      segment_end_before_local: null,
      generated_through_local: '2099-11-10T08:00',
      until_local_date: null,
    },
  ],
  planning_occurrences: [
    timedVisit(visit, '2099-11-04', [erik, mehmet]),
    // Erik's other visit on the next day.
    timedVisit(otherVisit, '2099-11-05', [erik]),
    timedVisit(foreignVisit, '2099-11-04', [stranger], {
      organization_id: ORGANIZATION_B,
      series_id: series,
      series_lineage_id: series,
      original_start_local: '2099-11-04T08:00',
    }),
    ...[[seriesVisit, '2099-11-03'] as const, [laterSeriesVisit, '2099-11-10'] as const].map(
      ([visitId, date]) =>
        timedVisit(visitId, date, [erik, mehmet], {
          assignments: [assignment(4, visitId, erik), assignment(5, visitId, mehmet, team)],
          series_id: series,
          series_lineage_id: series,
          original_start_local: `${date}T08:00`,
        }),
    ),
  ],
  planning_occurrence_assignments: [
    assignment(1, visit, erik),
    assignment(2, visit, mehmet),
    assignment(3, otherVisit, erik),
    assignment(4, seriesVisit, erik),
    assignment(5, seriesVisit, mehmet, team),
  ],
});

const seed = (): Record<string, Row[]> => ({ ...personnel(), ...visits() });

const world = installActionWorld(seed());
const waits = await installRequestWaits(world);
const logged = spyOn(console, 'error').mockImplementation(() => undefined);
const {
  createPlanningEntry,
  extendPlanningSeriesHorizon,
  reschedulePlanningSeries,
  setPlanningOccurrenceStatus,
  updatePlanningCalendarEntry,
} = await import('@/lib/planning/actions');

/** Runs one action in a fresh world; `change` prepares what is wrong in it. */
async function run<Answer>(action: () => Promise<Answer>, change: () => void = () => {}) {
  signInAs(world, 'buero');
  world.tables = seed();
  world.rpcCalls = [];
  world.rpc = ({ name }) => ({
    data: ['update_planning_occurrence', 'set_planning_occurrence_status'].includes(name) ? 4 : [visit],
    error: null,
  });
  waits.reset();
  logged.mockClear();
  change();
  const answer = await action();
  return { answer, rounds: waits.rounds, requests: waits.rounds.flat(), writes: world.rpcCalls };
}
const failing =
  (...names: string[]) =>
  () => {
    for (const name of names) waits.failing.add(name);
  };

// Friday 2099-11-06: free for Erik and Mehmet.
const freeDay = { plannedDate: '2099-11-06', plannedTime: '09:00' };
const move = (changes: Parameters<typeof updatePlanningCalendarEntry>[1] = {}, visitId = visit) =>
  updatePlanningCalendarEntry(visitId, { ...freeDay, ...changes });
const entry = {
  entryKind: 'job_visit',
  internalType: null,
  jobId: job,
  title: null,
  description: null,
  location: null,
  timeKind: 'timed',
  startsAtLocal: '2099-11-06T09:00',
  durationMinutes: 60,
  durationDays: null,
  assignmentDrafts: [{ employeeRecordId: erik, teamSourceId: null }],
  teamIds: [team],
  overrideReason: null,
  assessmentFingerprint: null,
  idempotencyKey: id(9, 60),
  recurrence: null,
};
const create = (changes: Row = {}) => createPlanningEntry({ ...entry, ...changes });
const reschedule = (changes: Parameters<typeof reschedulePlanningSeries>[2] = {}, visitId = seriesVisit) =>
  reschedulePlanningSeries(visitId, 'series', { plannedTime: '11:00', ...changes });
const cancel = (visitId = visit, shownVersion?: number) =>
  setPlanningOccurrenceStatus(visitId, 'cancelled', 'Termin entfällt', shownVersion);

const withChanged = (table: string, changes: Row, match: (row: Row) => boolean) => () => {
  for (const row of world.tables[table] ?? []) if (match(row)) Object.assign(row, changes);
};
const personLeft = () => {
  world.tables.employee_records = (world.tables.employee_records ?? []).filter(({ id }) => id !== mehmet);
};
const asEmployee = () => {
  world.memberships = [{ orgId: ORGANIZATION_A, role: 'employee' }];
};

// The waits in a row of each save, identity and write included, and its requests. Mehmet is an
// apprentice and the job requires a Gasschein, so these are the longest chains.
const savesIn = async (
  name: string,
  action: () => Promise<{ success: boolean }>,
  expected: { waits: number; requests: number },
) => {
  const { answer, rounds, requests, writes } = await run(action);
  assert.equal(answer.success, true, `${name} saves: ${JSON.stringify(answer)}`);
  assert.equal(writes.length, 1, `${name} writes once`);
  assert.deepEqual(
    { waits: rounds.length, requests: requests.length },
    expected,
    `${name}: ${JSON.stringify(rounds)}`,
  );
  assert.ok(requests.filter((read) => read === 'employee_records').length <= 1, `${name} reads people once`);
  // The write refuses a newer version. The crew or a person read before or beside the version could be
  // older than it, and the save would undo a change of the crew, or miss an exit, without a refusal.
  const firstRead = (table: string) => rounds.findIndex((round) => round.includes(table));
  for (const table of ['planning_occurrence_assignments', 'employee_records'])
    assert.ok(
      firstRead(table) === -1 || firstRead(table) > firstRead('planning_occurrences'),
      `${name} reads ${table} after the version`,
    );
};
// Lena remains in the trade team after leaving the job. The later visit has its own crew.
const afterRemoval = () => {
  world.tables.vacation_requests = [];
  world.tables.team_memberships?.push({
    ...inA,
    id: id(9, 51),
    team_id: team,
    employee_record_id: lena,
    valid_from: '2020-01-01',
    valid_until: null,
  });
};
const differentLaterCrew = () => {
  afterRemoval();
  withChanged(
    'planning_occurrences',
    { assignments: [assignment(6, laterSeriesVisit, erik)] },
    (row) => row.id === laterSeriesVisit,
  )();
};
const first = '2099-11-03T08:00';
const later = '2099-11-10T08:00';
const direct = { employeeRecordId: erik, teamSourceId: null };
const fromTeam = { employeeRecordId: mehmet, teamSourceId: team };
const shown = { version: 3, employeeRecordIds: [erik, mehmet] };
for (const { selectedEmployeeRecordIds, expected } of [
  { selectedEmployeeRecordIds: [mehmet, erik], expected: [direct, fromTeam] },
  { selectedEmployeeRecordIds: [mehmet], expected: [{ ...fromTeam, teamSourceId: null }] },
  { selectedEmployeeRecordIds: [], expected: [] },
]) {
  const result = await run(
    () =>
      updatePlanningCalendarEntry(seriesVisit, { plannedTime: '11:00', shown, selectedEmployeeRecordIds }),
    () => {
      world.tables.job_capability_requirements = [];
    },
  );
  assert.equal(result.answer.success, true, JSON.stringify(result.answer));
  assert.deepEqual(
    result.writes[0]?.args.p_assignments,
    expected,
    'moving only this visit keeps team sources unless the people change',
  );
}
for (const selection of [
  {},
  { selectedEmployeeRecordIds: [mehmet, erik] },
  { selectedUserIds: [erikUser, mehmetUser] },
]) {
  const result = await run(() => reschedule({ ...selection, shown }), differentLaterCrew);
  assert.equal(result.answer.success, true);
  assert.deepEqual(
    result.writes[0]?.args.p_assignments,
    [
      { ...direct, occurrenceOriginalStartLocal: first },
      { ...fromTeam, occurrenceOriginalStartLocal: first },
      { ...direct, occurrenceOriginalStartLocal: later },
    ],
    'a time change keeps a removed team member off the series and preserves the later crew',
  );
  const items = result.writes[0]?.args.p_occurrences;
  assert.ok(Array.isArray(items));
  const target: unknown = items[1];
  assert.ok(isJsonRecord(target));
  assert.deepEqual(
    [target.expectedVersion, target.expectedEmployeeRecordIds],
    [3, [erik]],
    'the save checks the later visit against the crew it read',
  );
}
const emptyLater = await run(
  () => reschedulePlanningSeries(seriesVisit, 'future', { plannedTime: '11:00' }),
  withChanged('planning_occurrences', { assignments: [] }, (row) => row.id === laterSeriesVisit),
);
assert.equal(emptyLater.answer.success, true);
assert.deepEqual(
  emptyLater.writes[0]?.args.p_assignments,
  [
    { ...direct, occurrenceOriginalStartLocal: first },
    { ...fromTeam, occurrenceOriginalStartLocal: first },
  ],
  'a series move keeps an empty later visit empty',
);
const cleared = await run(() => reschedule({ selectedEmployeeRecordIds: [] }));
assert.deepEqual(
  cleared.writes[0]?.args.p_assignments,
  [],
  'an explicit empty selection clears a staffed series',
);
const replaced = await run(() => reschedule({ selectedEmployeeRecordIds: [erik] }));
assert.deepEqual(
  replaced.writes[0]?.args.p_assignments,
  [first, later].map((occurrenceOriginalStartLocal) => ({ ...direct, occurrenceOriginalStartLocal })),
  'a different selection replaces both crews',
);

const extend = () => {
  // The in-memory reader takes the first row in table order. Extension reads newest first.
  world.tables.planning_occurrences?.reverse();
  return extendPlanningSeriesHorizon(series);
};
const extended = await run(extend, afterRemoval);
assert.equal(extended.answer.success, true, JSON.stringify(extended.answer));
assert.deepEqual(
  waits.orders.filter(({ table }) => table === 'planning_occurrences'),
  [{ table: 'planning_occurrences', column: 'original_start_local', ascending: false }],
  'an extension requests the newest regular visit first',
);
assert.deepEqual(
  extended.writes[0]?.args.p_assignments,
  [direct, fromTeam].map((person) => ({ ...person, occurrenceOriginalStartLocal: '2099-11-17T08:00' })),
  'extending a series keeps a removed team member off the job',
);
const extensionItems = extended.writes[0]?.args.p_occurrences;
const extensionItem: unknown = Array.isArray(extensionItems) ? extensionItems[0] : null;
assert.ok(isJsonRecord(extensionItem));
assert.deepEqual(
  extensionItem.expectedSource,
  { id: laterSeriesVisit, version: 3, expectedEmployeeRecordIds: [erik, mehmet] },
  'the extension checks the latest regular visit and its crew',
);
for (const change of [{ is_exception: true }, { status: 'cancelled' }]) {
  const earlier = await run(
    extend,
    withChanged('planning_occurrences', change, (row) => row.id === laterSeriesVisit),
  );
  const items = earlier.writes[0]?.args.p_occurrences;
  const item: unknown = Array.isArray(items) ? items[0] : null;
  assert.ok(isJsonRecord(item) && isJsonRecord(item.expectedSource));
  assert.equal(item.expectedSource.id, seriesVisit, 'the extension skips substitutes and cancelled visits');
}
for (const save of [create, extend, reschedule]) {
  const { answer } = await run(save, () => {
    world.rpc = () => ({ data: null, error: { message: 'planning_job_parked' } });
  });
  assert.deepEqual(answer, { success: false, error: 'planning_job_parked' }, save.name);
}

const staleExtension = await run(extend, () => {
  world.rpc = () => ({ data: null, error: { message: 'stale_planning_occurrence' } });
});
assert.deepEqual(
  staleExtension.answer,
  { success: false, error: 'stale_series' },
  'a change to the source crew refuses the extension',
);
assert.equal(staleExtension.writes.length, 1, 'a stale extension never retries the approval');

await savesIn('a move', () => move(), { waits: 6, requests: 18 });
await savesIn('a move to other people', () => move({ selectedUserIds: [erikUser, mehmetUser] }), {
  waits: 6,
  requests: 18,
});
await savesIn('a move to other records', () => move({ selectedEmployeeRecordIds: [erik, mehmet] }), {
  waits: 6,
  requests: 18,
});
await savesIn('a new visit', () => create({ teamIds: [] }), { waits: 4, requests: 15 });
await savesIn('a new visit with a team', () => create(), { waits: 5, requests: 17 });
await savesIn('a series with a team', () => reschedule(), { waits: 6, requests: 19 });
await savesIn('a series with new people', () => reschedule({ selectedEmployeeRecordIds: [erik] }), {
  waits: 6,
  requests: 18,
});
await savesIn('a cancellation', () => cancel(), { waits: 3, requests: 3 });

// Employment conditions that start after the visit are not read: a long plan for them costs no page.
const planned = await run(
  () => move(),
  () => {
    const [condition] = world.tables.employment_conditions ?? [];
    for (let index = 0; index < 1200; index += 1)
      world.tables.employment_conditions?.push({
        ...condition,
        id: id(9, 1000 + index),
        valid_from: '2100-01-01',
      });
  },
);
assert.equal(planned.answer.success, true);
assert.equal(planned.requests.length, 18, 'future employment conditions cost no request');

/** The action is refused with this code and writes nothing. */
const refused = async (
  name: string,
  action: () => Promise<{ success: boolean }>,
  code: string,
  change?: () => void,
) => {
  const { answer, requests, writes } = await run(action, change);
  assert.ok(!answer.success && 'error' in answer, `${name} is refused`);
  assert.equal(answer.error, code, name);
  assert.deepEqual(writes, [], `${name} writes nothing`);
  assert.ok(!requests.some((request) => /^rpc\/(?!list_)/.test(request)), `${name} sends no write`);
  return { answer, requests };
};

// The role decides before any read of the organization.
for (const [name, action] of Object.entries({ move, create, reschedule, cancel })) {
  const { requests } = await refused(`an employee's ${name}`, () => action(), 'not_authorized', asEmployee);
  assert.deepEqual(requests, ['identity'], `an employee's ${name} reads nothing`);
}

// Reads that start together keep the order of the refusals: the visit, its people, the selection,
// the edit, the assessment. Each case but the last two is wrong in a later step too.
const strangers = { selectedUserIds: [strangerUser] };
const noStart = withChanged('planning_occurrences', { start_at: null }, ({ id }) => id === visit);
await refused('a foreign visit', () => move(strangers, foreignVisit), 'not_found');
const unreadable = async (name: string, action: Parameters<typeof refused>[1], ...tables: string[]) => {
  await refused(name, action, 'load_failed', failing(...tables));
  assert.equal(new Set(logged.mock.calls.map(([label]) => label)).size, tables.length, name);
};
const moveStranger = () => move(strangers);
const moveSeries = () => reschedule(strangers);
await unreadable('visit to move', moveStranger, 'planning_occurrences');
await unreadable('visit to cancel', cancel, 'planning_occurrences');
await unreadable('visit to reschedule', moveSeries, 'planning_occurrences');
await unreadable('series to reschedule', moveSeries, 'planning_series');
await unreadable('series to extend', extend, 'planning_series');
await unreadable('selected member', moveStranger, 'employee_records');
await unreadable(
  'selected record',
  () => reschedule({ selectedEmployeeRecordIds: [erik] }),
  'employee_records',
);
await unreadable('current crew', moveStranger, 'planning_occurrence_assignments');
await refused('a person of another organization', () => move(strangers), 'member_not_found', noStart);
await refused(
  'a record of another organization',
  () => move({ selectedEmployeeRecordIds: [stranger] }),
  'employee_not_found',
  noStart,
);
await refused(
  'a visit without a start',
  () => move(),
  'invalid_occurrence',
  () => {
    noStart();
    failing('employee_records')();
  },
);
await refused('a visit whose person is gone', () => move(), 'assessment_failed', personLeft);

const foreignSeries = await refused(
  'a foreign series',
  () => reschedule(strangers, foreignVisit),
  'series_not_found',
);
assert.ok(!foreignSeries.requests.includes('planning_series'), 'a foreign visit leads to no series');
await refused('a missing series', moveSeries, 'series_not_found', () => {
  world.tables.planning_series = [];
});
// The visit is read first; the second read of its table is the series' other visits.
await unreadable('other visits', moveSeries, 'planning_occurrences#2');
await unreadable('series and other visits', moveSeries, 'planning_series', 'planning_occurrences#2');
await refused(
  'a started selection cannot put a removed person back on the later visit',
  () => reschedule({ selectedEmployeeRecordIds: [erik, mehmet], shown }),
  'started_occurrence',
  () => {
    differentLaterCrew();
    withChanged(
      'planning_occurrences',
      {
        start_at: '2020-01-07T07:00:00.000Z',
        end_at: '2020-01-07T09:00:00.000Z',
        original_start_local: '2020-01-07T08:00',
      },
      (row) => row.id === seriesVisit,
    )();
  },
);
await refused(
  'a series with only exceptions has no visits to reschedule',
  () => reschedule(strangers),
  'no_mutable_occurrences',
  withChanged('planning_occurrences', { is_exception: true }, (row) => row.series_id === series),
);
await unreadable('extension crew', extend, 'planning_occurrences');
await unreadable('series count', extend, 'planning_occurrences#2');
await refused('a series for a stranger', () => reschedule(strangers), 'member_not_found');
await refused(
  'a new visit with an unreadable team',
  () => create(),
  'team_load_failed',
  failing('team_memberships'),
);
await refused(
  'a new visit for a person of another organization',
  () => create({ teamIds: [], assignmentDrafts: [{ employeeRecordId: stranger, teamSourceId: null }] }),
  'assessment_failed',
);
await refused('a foreign cancellation', () => cancel(foreignVisit), 'not_found');

// A check that cannot be read is a failure, never a pass.
for (const table of [
  'employee_records',
  'profiles',
  'rpc/list_planning_occurrences_in_period',
  'work_schedules',
  'employment_conditions',
  'vacation_requests',
  'sickness_reports',
  'school_days',
  'job_capability_requirements',
  'organization_qualification_settings',
  'organization_capabilities',
  'employee_capabilities',
])
  for (const [name, action] of Object.entries({ move, create, reschedule }))
    await refused(`a ${name} without ${table}`, () => action(), 'assessment_failed', failing(table));
// The holiday calendar's reader throws; unreadable people are named before it.
await assert.rejects(
  run(() => move(), failing('organization_calendar')),
  /organization_calendar_read_failed/,
);
assert.deepEqual(world.rpcCalls, [], 'an unreadable holiday calendar writes nothing');
await refused(
  'a move without people and holidays',
  () => move(),
  'assessment_failed',
  failing('employee_records', 'organization_calendar'),
);

// The assessment still sees every conflict, names its person, and takes only its own confirmation.
const conflictsOf = async (name: string, action: () => Promise<{ success: boolean }>) => {
  const { answer } = await refused(name, action, 'planning_warning');
  assert.ok('conflicts' in answer && Array.isArray(answer.conflicts), name);
  return answer.conflicts.map((conflict) => [conflict.kind, conflict.employeeName]);
};
const onTheOtherVisit = { plannedDate: '2099-11-05', plannedTime: '08:00' };
assert.deepEqual(await conflictsOf('an overlap', () => move(onTheOtherVisit)), [['overlap', 'Erik Lindner']]);
assert.deepEqual(await conflictsOf('too long a visit', () => move({ estimatedDurationMinutes: 600 })), [
  ['over_capacity', 'Erik Lindner'],
  ['over_capacity', 'Aydın'],
]);
assert.deepEqual(
  await conflictsOf('an absent person', () =>
    move({
      plannedDate: '2099-11-05',
      selectedUserIds: [erikUser, lenaUser],
      estimatedDurationMinutes: 30,
      plannedTime: '14:00',
    }),
  ),
  [
    ['approved_absence', 'Hartmann'],
    ['over_capacity', 'Hartmann'],
  ],
);
assert.deepEqual(
  await conflictsOf('a person who left', () => move({ selectedEmployeeRecordIds: [erik, leaver] })),
  [['outside_employment', 'Neumann']],
);
assert.deepEqual(
  await conflictsOf('a missing qualification', () => move({ selectedEmployeeRecordIds: [mehmet] })),
  [['qualification', null]],
);

// The start of an apprenticeship can be corrected after its school days were entered; they still count.
const correctedStart = () => {
  withChanged(
    'employment_conditions',
    { valid_from: '2100-01-01' },
    (row) => row.employee_record_id === mehmet,
  )();
  world.tables.school_days = [
    {
      id: id(9, 70),
      ...inA,
      employee_record_id: mehmet,
      kind: 'block',
      weekday: null,
      start_date: '2099-11-06',
      end_date: '2099-11-06',
      cancelled_at: null,
    },
  ];
};
const schoolDay = await refused('a school day', () => move(), 'planning_warning', correctedStart);
assert.ok('conflicts' in schoolDay.answer && Array.isArray(schoolDay.answer.conflicts));
assert.deepEqual(
  schoolDay.answer.conflicts.map((conflict) => [conflict.kind, conflict.employeeName]),
  [
    ['approved_absence', 'Aydın'],
    ['over_capacity', 'Aydın'],
  ],
);

const tooLong = { estimatedDurationMinutes: 600, overrideReason: 'Notdienst bestätigt' };
await refused(
  'a stale confirmation',
  () => move({ ...tooLong, assessmentFingerprint: 'f'.repeat(64) }),
  'stale_assessment',
);
const { answer: warning } = await run(() => move({ estimatedDurationMinutes: 600 }));
assert.ok(!warning.success && warning.fingerprint);
const { fingerprint } = warning;
const confirmed = await run(() => move({ ...tooLong, assessmentFingerprint: fingerprint }));
assert.equal(confirmed.answer.success, true);
const [write] = confirmed.writes;
assert.deepEqual(
  [
    write?.args.p_organization_id,
    write?.args.p_actor_id,
    write?.args.p_expected_version,
    write?.args.p_override_reason,
  ],
  [ORGANIZATION_A, CALLER_ID, 3, 'Notdienst bestätigt'],
);

// The write names the people the save read, also when it selects others: a team edit changes them without a
// new version. A visit without people names nobody, which is not the same as leaving them out.
const expectedPeople = async (action: () => Promise<{ success: boolean }>, change?: () => void) => {
  const { answer, writes } = await run(action, change);
  assert.equal(answer.success, true);
  const args = writes[0]?.args;
  const saved = args?.p_series ?? args?.p_occurrence;
  assert.ok(typeof saved === 'object' && saved !== null && 'expectedEmployeeRecordIds' in saved);
  return saved.expectedEmployeeRecordIds;
};
const saves: ((
  changes?: Parameters<typeof updatePlanningCalendarEntry>[1],
) => Promise<{ success: boolean }>)[] = [move, reschedule];
const nobody = () => {
  world.tables.planning_occurrence_assignments = [];
  withChanged('planning_occurrences', { assignments: [] }, (row) => row.series_id === series)();
};
for (const save of saves) {
  assert.deepEqual(await expectedPeople(() => save()), [erik, mehmet]);
  assert.deepEqual(await expectedPeople(() => save({ selectedEmployeeRecordIds: [erik] })), [erik, mehmet]);
  assert.deepEqual(await expectedPeople(() => save(), nobody), []);
}

// The write refuses a visit that changed after it was read.
for (const save of saves) {
  const stale = await run(
    () => save(),
    () => {
      world.rpc = () => ({ data: null, error: { message: 'stale_planning_occurrence' } });
    },
  );
  assert.deepEqual(stale.answer, { success: false, error: 'stale_occurrence' });
}

// A form or a card names the visit it showed. A visit that changed after that is refused before any warning and
// before the write; the people count too, because a team edit leaves the version.
const newerVersion = withChanged('planning_occurrences', { version: 4 }, () => true);
const longerThanCapacity = { estimatedDurationMinutes: 600 };
for (const save of saves) {
  await refused(
    'a visit moved meanwhile',
    () => save({ ...longerThanCapacity, shown }),
    'stale_occurrence',
    () => newerVersion(),
  );
  await refused(
    'a visit whose people changed meanwhile',
    () => save({ ...longerThanCapacity, shown: { ...shown, employeeRecordIds: [erik] } }),
    'stale_occurrence',
  );
  await refused(
    'a visit that lost its people meanwhile',
    () => save({ selectedEmployeeRecordIds: [erik], shown }),
    'stale_occurrence',
    nobody,
  );
}
// A visit nobody else touched saves in one step and costs no further wait or request.
const untouched = { shown: { version: 3, employeeRecordIds: [mehmet, erik] } };
await savesIn('a move of the visit as shown', () => move(untouched), { waits: 6, requests: 18 });
await savesIn('a series as shown', () => reschedule(untouched), { waits: 6, requests: 19 });

// A cancellation compares the version alone: a change of the people does not stop it.
await refused('a cancelled visit moved meanwhile', () => cancel(visit, 3), 'stale_occurrence', newerVersion);
await savesIn('a cancellation of the visit as shown', () => cancel(visit, 3), { waits: 3, requests: 3 });
const staleCancel = await run(
  () => cancel(visit, 3),
  () => {
    world.rpc = () => ({ data: null, error: { message: 'stale_planning_occurrence' } });
  },
);
assert.deepEqual(staleCancel.answer, { success: false, error: 'stale_occurrence' });
