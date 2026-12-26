// How often creating a job, converting a request into one and changing a team wait for the database, and
// that the qualification check and the visit's capacity check, which run side
// by side, keep every refusal and its order: the real actions over the
// in-memory database. The qualification check speaks first, and nothing is
// written before both passed.
import { spyOn } from 'bun:test';
import assert from 'node:assert/strict';
import { isJsonRecord } from '@/lib/supabase/json';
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
const [erik, mehmet, stranger] = [id(1, 1), id(1, 2), id(1, 3)];
const [erikUser, mehmetUser, strangerUser] = [id(2, 1), id(2, 2), id(2, 3)];
const [capability, templateVersion] = [id(3, 1), id(4, 1)];
// Two jobs without people yet, each with its visit: one on a free day, one beside other work.
const [quietJob, crowdedJob] = [id(5, 1), id(5, 2)];
const [openRequest, closedRequest, convertedRequest, foreignRequest] = [
  id(8, 1),
  id(8, 2),
  id(8, 3),
  id(8, 4),
];
const client = id(8, 5);
const inA = { organization_id: ORGANIZATION_A };
// Far ahead, so no visit has started whatever day the suite runs. Both are weekdays.
const [freeDay, busyDay] = ['2099-11-06', '2099-11-05'];

type Row = Record<string, unknown>;
const person = (recordId: string, userId: string, organizationId = ORGANIZATION_A): Row => ({
  id: recordId,
  organization_id: organizationId,
  user_id: userId,
  first_name: null,
  last_name: null,
  entry_date: '2020-01-01',
  exit_date: null,
  employee_earlier_employments: [],
  personnel_access_lifecycles: [],
});
const visitOf = (jobId: string, index: number, day: string): Row => ({
  id: id(7, index),
  ...inA,
  job_id: jobId,
  legacy_source_job_id: jobId,
  status: 'scheduled',
  version: 2,
  time_kind: 'timed',
  start_at: `${day}T07:00:00.000Z`,
  end_at: `${day}T09:00:00.000Z`,
  start_date: null,
  end_date_exclusive: null,
  original_start_local: `${day}T08:00`,
  assignments: [],
});
const requestRow = (requestId: string, status: string): Row => ({
  id: requestId,
  ...inA,
  client_id: client,
  summary: 'Heizung fällt aus',
  status,
});
const crew = [erik, mehmet];
const personnel = (): Record<string, Row[]> => ({
  employee_records: [
    person(erik, erikUser),
    person(mehmet, mehmetUser),
    person(stranger, strangerUser, ORGANIZATION_B),
  ],
  profiles: [
    { id: erikUser, first_name: 'Erik', last_name: 'Lindner' },
    { id: mehmetUser, first_name: 'Mehmet', last_name: 'Aydın' },
  ],
  work_schedules: crew.map((recordId, index) => ({
    id: id(6, index),
    ...inA,
    employee_record_id: recordId,
    valid_from: '2020-01-01',
    monday_minutes: 480,
    tuesday_minutes: 480,
    wednesday_minutes: 480,
    thursday_minutes: 480,
    friday_minutes: 480,
    saturday_minutes: 0,
    sunday_minutes: 0,
  })),
  employment_conditions: crew.map((recordId, index) => ({
    id: id(6, 10 + index),
    ...inA,
    employee_record_id: recordId,
    valid_from: '2020-01-01',
    // An apprentice: the capacity check reads the school days too, its longest chain.
    employment_type: recordId === mehmet ? 'ausbildung' : 'vollzeit',
    weekly_hours: 40,
    vacation_days_per_year: 30,
  })),
});
const work = (): Record<string, Row[]> => ({
  jobs: [
    { id: quietJob, ...inA, planned_date: freeDay },
    { id: crowdedJob, ...inA, planned_date: busyDay },
  ],
  // Both jobs ask for a Gasschein, as the template does.
  job_capability_requirements: [quietJob, crowdedJob].map((jobId, index) => ({
    id: id(6, 40 + index),
    ...inA,
    job_id: jobId,
    capability_id: capability,
    require_confirmation: false,
  })),
  // The template asks for a Gasschein, which only Erik holds.
  work_template_capability_requirements: [
    {
      id: id(6, 20),
      ...inA,
      version_id: templateVersion,
      capability_id: capability,
      require_confirmation: false,
      sort_order: 0,
    },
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
      id: id(6, 30),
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
  client_requests: [
    requestRow(openRequest, 'offen'),
    requestRow(closedRequest, 'geschlossen'),
    requestRow(convertedRequest, 'umgewandelt'),
    { ...requestRow(foreignRequest, 'offen'), organization_id: ORGANIZATION_B },
  ],
  // Both already work 08:00 to 10:00 in Berlin on the busy day.
  planning_occurrences: [
    {
      id: id(7, 1),
      ...inA,
      status: 'scheduled',
      time_kind: 'timed',
      start_at: `${busyDay}T07:00:00.000Z`,
      end_at: `${busyDay}T09:00:00.000Z`,
      start_date: null,
      end_date_exclusive: null,
      assignments: crew.map((recordId) => ({ employee_record_id: recordId })),
    },
    visitOf(quietJob, 2, freeDay),
    visitOf(crowdedJob, 3, busyDay),
  ],
});

const seed = (): Record<string, Row[]> => ({ ...personnel(), ...work() });

const world = installActionWorld(seed());
const waits = await installRequestWaits(world);
const logged = spyOn(console, 'error').mockImplementation(() => undefined);
const { createJob, updateJobAssignments } = await import('@/lib/jobs/actions');
const { convertRequestToJob } = await import('@/lib/requests/actions');

/** Lets the reads a refusal no longer waited for end, so they never join the next call's waits. */
async function finishLeftoverReads(): Promise<void> {
  let seen = -1;
  while (seen !== waits.rounds.length) {
    seen = waits.rounds.length;
    for (let turn = 0; turn < 20; turn += 1) await new Promise((resolve) => setImmediate(resolve));
  }
}

const newJob = {
  title: 'Gastherme Inbetriebnahme',
  jobNumber: 'A-2099-201',
  plannedDate: freeDay,
  plannedTime: '08:00',
  estimatedDurationMinutes: 120,
  selectedUserIds: [erikUser],
};
type Changes = Partial<Parameters<typeof createJob>[0]>;

/** Runs one action in a fresh world whose named requests fail. */
async function run<Answer>(action: () => Promise<Answer>, failing: string[] = []) {
  signInAs(world, 'buero');
  world.tables = seed();
  world.rpcCalls = [];
  world.rpc = () => ({
    data: { id: quietJob, ...inA, status: 'nicht_bearbeitet', priority: 'mittel', title: newJob.title },
    error: null,
  });
  waits.reset();
  logged.mockClear();
  for (const name of failing) waits.failing.add(name);
  const answer = await action();
  const rounds = [...waits.rounds];
  await finishLeftoverReads();
  return { answer, rounds, writes: world.rpcCalls };
}
const create = (changes: Changes = {}, failing: string[] = []) =>
  run(() => createJob({ ...newJob, ...changes }), failing);

// The waits in a row up to the write, identity and write included.
const template = { templateVersionId: templateVersion };
const savedJobs: Array<[name: string, changes: Changes, expected: { waits: number; requests: number }]> = [
  ['people and a date', {}, { waits: 5, requests: 17 }],
  ['an apprentice', { selectedUserIds: [erikUser, mehmetUser] }, { waits: 5, requests: 18 }],
  ['people, a date and a template', template, { waits: 5, requests: 20 }],
  ['people without a date', { plannedDate: '' }, { waits: 4, requests: 6 }],
  ['a date without people', { selectedUserIds: [] }, { waits: 3, requests: 3 }],
];
for (const [name, changes, expected] of savedJobs) {
  const { answer, rounds, writes } = await create(changes);
  assert.equal(answer.success, true, `${name}: ${JSON.stringify(answer)}`);
  assert.equal(writes.length, 1, `${name} writes once`);
  assert.deepEqual(rounds.at(-1), ['rpc/create_job_with_visit_assessment'], `${name} writes last and alone`);
  assert.deepEqual(
    { waits: rounds.length, requests: rounds.flat().length },
    expected,
    `${name}: ${JSON.stringify(rounds)}`,
  );
}

/** The job is refused with this code and nothing is written, not even after the answer. */
async function refused(name: string, code: string, changes: Changes, failing: string[] = []) {
  const { answer, rounds, writes } = await create(changes, failing);
  assert.ok(!answer.success, `${name} is refused`);
  assert.equal(answer.error, code, name);
  assert.deepEqual(writes, [], `${name} writes nothing`);
  return { answer, rounds };
}

/** The last call logged the capacity failure that its answer does not name. */
function assertCapacityFailureLogged(): void {
  assert.ok(
    logged.mock.calls.some(([label]) => String(label).includes('capacity check failed')),
    'the failure behind an earlier refusal is logged',
  );
}

// The role decides before both checks.
signInAs(world, 'employee');
waits.reset();
assert.deepEqual(await createJob(newJob), { success: false, error: 'not_authorized' });
await finishLeftoverReads();
assert.deepEqual(waits.rounds, [['identity']], 'an employee reads nothing');

// Each check alone, then both: the qualification check speaks first.
const unqualified = { ...template, selectedUserIds: [mehmetUser] };
const overlapping = { plannedDate: busyDay };
const gap = await refused('a missing qualification', 'qualification_warning', unqualified);
const overlap = await refused('an overlap', 'planning_warning', overlapping);
assert.ok('conflicts' in overlap.answer);
assert.deepEqual(
  overlap.answer.conflicts.map((conflict) => [conflict.kind, conflict.employeeName]),
  [['overlap', 'Erik Lindner']],
);
const both = await refused('both', 'qualification_warning', { ...unqualified, ...overlapping });
assert.ok('evaluation' in both.answer && !('conflicts' in both.answer), 'both name the qualification only');
await refused('a person of another organization', 'member_not_found', {
  ...overlapping,
  selectedUserIds: [strangerUser],
});
assert.equal(gap.rounds.length, 4, 'a missing qualification does not wait for the capacity check');

// A check that cannot be read is a failure, never a pass, and keeps its place in the order.
for (const table of [
  'work_template_capability_requirements',
  'organization_qualification_settings',
  'organization_capabilities',
  'employee_capabilities',
])
  await refused(`an overlap without ${table}`, 'load_failed', { ...template, ...overlapping }, [table]);
const capacityReads = [
  'work_schedules',
  'vacation_requests',
  'sickness_reports',
  'school_days',
  'rpc/list_planning_occurrences_in_period',
];
for (const table of capacityReads) {
  await refused(`a job without ${table}`, 'load_failed', { selectedUserIds: [mehmetUser] }, [table]);
  await refused(`a missing qualification without ${table}`, 'qualification_warning', unqualified, [table]);
}
// The holiday calendar's reader throws: no answer of its own, and none in place of the earlier refusal.
await refused('a job without holidays', 'unexpected_error', {}, ['organization_calendar']);
await refused('a missing qualification without holidays', 'qualification_warning', unqualified, [
  'organization_calendar',
]);
assertCapacityFailureLogged();

// Both confirmed: the write carries both reasons and both fingerprints.
assert.ok('evaluation' in both.answer);
const assignmentApproval = { fingerprint: both.answer.evaluation.fingerprint, reason: 'Erik kommt dazu' };
const twice = { ...unqualified, ...overlapping, assignmentApproval };
const second = await refused('a confirmed qualification', 'planning_warning', twice);
assert.ok('fingerprint' in second.answer);
const planningApproval = { fingerprint: second.answer.fingerprint, reason: 'Mit Mehmet abgestimmt' };
await refused('a stale capacity confirmation', 'stale_assessment', {
  ...twice,
  planningApproval: { ...planningApproval, fingerprint: 'f'.repeat(64) },
});
await refused('a stale qualification confirmation', 'stale_evaluation', {
  ...twice,
  planningApproval,
  assignmentApproval: { ...assignmentApproval, fingerprint: 'f'.repeat(64) },
});
const confirmed = await create({ ...twice, planningApproval });
assert.equal(confirmed.answer.success, true);
const args = confirmed.writes[0]?.args;
assert.ok(isJsonRecord(args?.p_visit_assessment));
assert.deepEqual(
  [
    args.p_organization_id,
    args.p_actor_id,
    args.p_coverage_fingerprint,
    args.p_override_reason,
    args.p_visit_assessment.capacity_fingerprint,
    args.p_visit_assessment.override_reason,
  ],
  [
    ORGANIZATION_A,
    CALLER_ID,
    assignmentApproval.fingerprint,
    assignmentApproval.reason,
    planningApproval.fingerprint,
    planningApproval.reason,
  ],
);

// --- The team of an existing job: the same two checks, the same order. ---
type TeamApprovals = [
  approval?: Parameters<typeof updateJobAssignments>[2],
  planningApproval?: Parameters<typeof updateJobAssignments>[4],
];
const assign = (
  jobId: string,
  userId: string,
  failing: string[] = [],
  [approval, planning]: TeamApprovals = [],
) => run(() => updateJobAssignments(jobId, [userId], approval, null, planning), failing);
async function teamRefused(name: string, code: string, ...call: Parameters<typeof assign>) {
  const { answer, writes } = await assign(...call);
  assert.ok(!answer.success, `${name} is refused`);
  assert.equal(answer.error, code, name);
  assert.deepEqual(writes, [], `${name} writes nothing`);
  return answer;
}

const assigned = await assign(quietJob, erikUser);
assert.equal(assigned.answer.success, true, JSON.stringify(assigned.answer));
assert.deepEqual(assigned.rounds.at(-1), ['rpc/replace_job_assignments_with_visit_assessment']);
assert.deepEqual(
  { waits: assigned.rounds.length, requests: assigned.rounds.flat().length },
  { waits: 7, requests: 27 },
  `a team: ${JSON.stringify(assigned.rounds)}`,
);

await teamRefused('a team of a missing job', 'job_not_found', id(5, 9), erikUser);
await teamRefused('an unqualified team', 'qualification_warning', quietJob, mehmetUser);
await teamRefused('an overlapping team', 'planning_warning', crowdedJob, erikUser);
const teamGap = await teamRefused('both for a team', 'qualification_warning', crowdedJob, mehmetUser);
await teamRefused('a team of a stranger', 'member_not_found', crowdedJob, strangerUser);
for (const table of ['job_capability_requirements', 'employee_capabilities'])
  await teamRefused(`an overlapping team without ${table}`, 'load_failed', crowdedJob, erikUser, [table]);
for (const table of ['planning_occurrences', 'job_assignments', 'work_schedules']) {
  await teamRefused(`a team without ${table}`, 'load_failed', quietJob, erikUser, [table]);
  await teamRefused(`an unqualified team without ${table}`, 'qualification_warning', quietJob, mehmetUser, [
    table,
  ]);
}
const noHolidays = ['organization_calendar'];
await teamRefused('a team without holidays', 'unexpected_error', quietJob, erikUser, noHolidays);
await teamRefused(
  'an unqualified team without holidays',
  'qualification_warning',
  quietJob,
  mehmetUser,
  noHolidays,
);

assert.ok('evaluation' in teamGap);
const teamApproval = { fingerprint: teamGap.evaluation.fingerprint, reason: 'Erik kommt dazu' };
const teamOverlap = await teamRefused(
  'a confirmed team',
  'planning_warning',
  crowdedJob,
  mehmetUser,
  [],
  [teamApproval],
);
assert.ok('fingerprint' in teamOverlap);
const teamPlanning = { fingerprint: teamOverlap.fingerprint, reason: 'Mit Mehmet abgestimmt' };
const confirmedTeam = await assign(crowdedJob, mehmetUser, [], [teamApproval, teamPlanning]);
assert.equal(confirmedTeam.answer.success, true);
const teamArgs = confirmedTeam.writes[0]?.args;
assert.deepEqual(
  [
    teamArgs?.p_organization_id,
    teamArgs?.p_expected_user_ids,
    teamArgs?.p_visit_version,
    teamArgs?.p_coverage_fingerprint,
    teamArgs?.p_override_reason,
    teamArgs?.p_capacity_fingerprint,
    teamArgs?.p_planning_override_reason,
  ],
  [
    ORGANIZATION_A,
    [],
    2,
    teamApproval.fingerprint,
    teamApproval.reason,
    teamPlanning.fingerprint,
    teamPlanning.reason,
  ],
);

// --- A request becomes a job: the checks of a new job, behind the request's own. ---
const convert = (changes: Changes = {}, failing: string[] = [], requestId = openRequest) =>
  run(() => convertRequestToJob(requestId, { ...newJob, clientId: client, ...changes }), failing);
async function conversionRefused(name: string, code: string, ...call: Parameters<typeof convert>) {
  const { answer, rounds, writes } = await convert(...call);
  assert.ok(!answer.success, `${name} is refused`);
  assert.equal(answer.error, code, name);
  assert.deepEqual(writes, [], `${name} writes nothing`);
  return { answer, rounds };
}

for (const [name, changes, expected] of savedJobs) {
  const { answer, rounds } = await convert(changes);
  assert.equal(answer.success, true, `a conversion with ${name}: ${JSON.stringify(answer)}`);
  assert.deepEqual(rounds.at(-1), ['rpc/convert_client_request_to_job_with_visit_assessment']);
  // One wait and one request more than a new job: the request itself.
  assert.deepEqual(
    { waits: rounds.length, requests: rounds.flat().length },
    { waits: expected.waits + 1, requests: expected.requests + 1 },
    `a conversion with ${name}: ${JSON.stringify(rounds)}`,
  );
}

// The request's own refusals start neither check, though both would refuse too.
const wrongTwice = { ...unqualified, ...overlapping };
const requestRefusals: Array<[name: string, code: string, changes: Changes, requestId: string]> = [
  ['a foreign request', 'request_not_found', {}, foreignRequest],
  ['a closed request', 'already_converted', {}, closedRequest],
  ['a converted request', 'already_converted', {}, convertedRequest],
  ['a job inside a project', 'standalone_job_only', { projectId: id(8, 6) }, openRequest],
  ['a request without a customer', 'client_required', { clientId: '' }, openRequest],
];
for (const [name, code, changes, requestId] of requestRefusals) {
  await conversionRefused(name, code, { ...wrongTwice, ...changes }, [], requestId);
  // Read after the leftover reads ended, so a check started in vain would show.
  assert.deepEqual(waits.rounds, [['identity'], ['client_requests']], `${name} starts neither check`);
}

const conversionGap = await conversionRefused(
  'an unqualified conversion',
  'qualification_warning',
  unqualified,
);
assert.equal(
  conversionGap.rounds.length,
  5,
  'an unqualified conversion does not wait for the capacity check',
);
await conversionRefused('an overlapping conversion', 'planning_warning', overlapping);
const conversionBoth = await conversionRefused('both for a conversion', 'qualification_warning', wrongTwice);
for (const table of capacityReads) {
  await conversionRefused(`a conversion without ${table}`, 'load_failed', { selectedUserIds: [mehmetUser] }, [
    table,
  ]);
  await conversionRefused(
    `an unqualified conversion without ${table}`,
    'qualification_warning',
    unqualified,
    [table],
  );
}
await conversionRefused('a conversion without holidays', 'unexpected_error', {}, noHolidays);
await conversionRefused(
  'an unqualified conversion without holidays',
  'qualification_warning',
  unqualified,
  noHolidays,
);
assertCapacityFailureLogged();

assert.ok('evaluation' in conversionBoth.answer);
const conversionApproval = {
  fingerprint: conversionBoth.answer.evaluation.fingerprint,
  reason: 'Erik kommt dazu',
};
const conversionOverlap = await conversionRefused('a confirmed conversion', 'planning_warning', {
  ...wrongTwice,
  assignmentApproval: conversionApproval,
});
assert.ok('fingerprint' in conversionOverlap.answer);
const conversionPlanning = {
  fingerprint: conversionOverlap.answer.fingerprint,
  reason: 'Mit Mehmet abgestimmt',
};
const converted = await convert({
  ...wrongTwice,
  assignmentApproval: conversionApproval,
  planningApproval: conversionPlanning,
});
assert.equal(converted.answer.success, true);
const conversionArgs = converted.writes[0]?.args;
assert.ok(isJsonRecord(conversionArgs?.p_visit_assessment));
assert.deepEqual(
  [
    conversionArgs.p_organization_id,
    conversionArgs.p_request_id,
    conversionArgs.p_coverage_fingerprint,
    conversionArgs.p_visit_assessment.capacity_fingerprint,
  ],
  [ORGANIZATION_A, openRequest, conversionApproval.fingerprint, conversionPlanning.fingerprint],
);
