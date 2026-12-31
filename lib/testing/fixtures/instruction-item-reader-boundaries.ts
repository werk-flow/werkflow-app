// The actual instruction list readers over the in-memory database: a person who
// has left the organization is still named on the items they created or ticked,
// but the reader gets neither their current email nor their avatar path. A
// current member keeps the full reference for the office; an assigned employee
// gets every person by name only. A list of another organization stays
// unreachable, and a failed membership read fails the list instead of exposing
// the person.
import assert from 'node:assert/strict';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  listProfileReferencesInWorld,
  signInAs,
} from './action-boundary-world';

const formerMemberId = '30000000-0000-4000-8000-000000000002';
const namelessId = '30000000-0000-4000-8000-000000000003';
const jobId = '91000000-0000-4000-8000-000000000101';
const foreignJobId = '91000000-0000-4000-8000-000000000109';
const projectId = '91000000-0000-4000-8000-000000000201';
const foreignProjectId = '91000000-0000-4000-8000-000000000209';
const now = '2026-10-01T08:00:00.000Z';

const itemRow = (
  id: string,
  organizationId: string,
  owner: { job_id: string | null; project_id: string | null },
  people: { created_by: string; last_status_changed_by: string | null },
): Record<string, unknown> => ({
  id,
  organization_id: organizationId,
  ...owner,
  ...people,
  content: 'Schritt',
  item_kind: 'task',
  requirement_state: 'required',
  group_label: null,
  notes: null,
  work_template_application_id: null,
  source_work_template_item_id: null,
  sort_order: 0,
  is_completed: people.last_status_changed_by !== null,
  completion_version: 0,
  last_status_changed_at: people.last_status_changed_by === null ? null : now,
  created_at: now,
  updated_at: now,
});

const world = installActionWorld({
  jobs: [
    { id: jobId, organization_id: ORGANIZATION_A },
    { id: foreignJobId, organization_id: ORGANIZATION_B },
  ],
  projects: [
    { id: projectId, organization_id: ORGANIZATION_A },
    { id: foreignProjectId, organization_id: ORGANIZATION_B },
  ],
  // The former member left organization A and now works for organization B.
  organization_members: [
    { id: 'member-caller', organization_id: ORGANIZATION_A, user_id: CALLER_ID, role: 'buero' },
    { id: 'member-nameless', organization_id: ORGANIZATION_A, user_id: namelessId, role: 'employee' },
    { id: 'member-elsewhere', organization_id: ORGANIZATION_B, user_id: formerMemberId, role: 'employee' },
  ],
  profiles: [
    {
      id: CALLER_ID,
      first_name: 'Bea',
      last_name: 'Büro',
      email: 'bea@example.test',
      avatar_path: 'avatars/bea.png',
    },
    {
      id: formerMemberId,
      first_name: 'Erik',
      last_name: 'Ehemalig',
      email: 'erik.neu@example.test',
      avatar_path: 'avatars/erik.png',
    },
    {
      id: namelessId,
      first_name: null,
      last_name: null,
      email: 'ohne.namen@example.test',
      avatar_path: 'avatars/ohne-namen.png',
    },
  ],
  job_assignments: [{ id: 'assignment', organization_id: ORGANIZATION_A, job_id: jobId, user_id: CALLER_ID }],
  job_instruction_items: [
    itemRow(
      '91000000-0000-4000-8000-000000000301',
      ORGANIZATION_A,
      { job_id: jobId, project_id: null },
      { created_by: formerMemberId, last_status_changed_by: CALLER_ID },
    ),
    itemRow(
      '91000000-0000-4000-8000-000000000303',
      ORGANIZATION_A,
      { job_id: jobId, project_id: null },
      { created_by: namelessId, last_status_changed_by: null },
    ),
    itemRow(
      '91000000-0000-4000-8000-000000000302',
      ORGANIZATION_A,
      { job_id: null, project_id: projectId },
      { created_by: CALLER_ID, last_status_changed_by: formerMemberId },
    ),
    itemRow(
      '91000000-0000-4000-8000-000000000309',
      ORGANIZATION_B,
      { job_id: foreignJobId, project_id: null },
      { created_by: formerMemberId, last_status_changed_by: null },
    ),
  ],
});
world.rpc = ({ name, args }) => {
  assert.equal(name, 'list_profile_references');
  return listProfileReferencesInWorld(world, args);
};
const actions = await import('@/lib/jobs/instruction-items-actions');

const formerMember = {
  userId: formerMemberId,
  firstName: 'Erik',
  lastName: 'Ehemalig',
  email: null,
  avatarPath: null,
};
const currentMember = {
  userId: CALLER_ID,
  firstName: 'Bea',
  lastName: 'Büro',
  email: 'bea@example.test',
  avatarPath: 'avatars/bea.png',
};
const nameless = {
  userId: namelessId,
  firstName: null,
  lastName: null,
  email: 'ohne.namen@example.test',
  avatarPath: 'avatars/ohne-namen.png',
};
const nameOnly = { email: null, avatarPath: null };

signInAs(world, 'buero');

// A job list names the former creator without their current email or avatar.
const jobList = await actions.getJobInstructionItems(jobId);
assert.equal(jobList.success, true, JSON.stringify(jobList));
assert.ok(jobList.success);
assert.deepEqual(
  jobList.items.map((item) => [item.creator, item.lastStatusChangedByProfile]),
  [
    [formerMember, currentMember],
    [nameless, null],
  ],
  'a former member keeps only the name; a current member keeps the full reference',
);

// The same holds for the person who last ticked a project item.
const projectList = await actions.getProjectInstructionItems(projectId);
assert.ok(projectList.success, JSON.stringify(projectList));
assert.deepEqual(
  projectList.items.map((item) => [item.creator, item.lastStatusChangedByProfile]),
  [[currentMember, formerMember]],
);

// The assigned employee reads the job's list with every person by name only.
signInAs(world, 'employee');
const employeeList = await actions.getJobInstructionItems(jobId);
assert.ok(employeeList.success, JSON.stringify(employeeList));
assert.deepEqual(
  employeeList.items.map((item) => [item.creator, item.lastStatusChangedByProfile]),
  [
    [formerMember, { ...currentMember, ...nameOnly }],
    [{ ...nameless, ...nameOnly }, null],
  ],
  'an employee gets no email and no avatar path',
);
// Apart from the people the two lists are the same.
const withoutPeople = (items: typeof jobList.items) =>
  items.map((item) => ({ ...item, creator: null, lastStatusChangedByProfile: null }));
assert.deepEqual(withoutPeople(employeeList.items), withoutPeople(jobList.items));
signInAs(world, 'buero');

// A list of another organization is unknown, as before.
assert.deepEqual(await actions.getJobInstructionItems(foreignJobId), {
  success: false,
  error: 'job_not_found',
});
assert.deepEqual(await actions.getProjectInstructionItems(foreignProjectId), {
  success: false,
  error: 'project_not_found',
});

// Without the membership read the reader cannot tell who left, so the list fails.
world.rpc = () => ({ data: null, error: { code: '08006', message: 'connection failure' } });
assert.deepEqual(await actions.getJobInstructionItems(jobId), { success: false, error: 'fetch_failed' });
