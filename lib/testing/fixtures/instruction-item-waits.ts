// How often a tick on the checklist waits for the database, and that fewer
// waits keep its answers: the real action over a PostgREST stand-in that
// answers the URLs it is sent (postgrest-rounds.ts). A field worker ticks an
// item of an assigned job only. An item of a coworker's job, of a project or
// of another organization is refused after one read and before any write. A
// failed read is a failure with one log line, never a refusal.
import { mock, spyOn } from 'bun:test';
import assert from 'node:assert/strict';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
import { RoundCountingDatabase } from './postgrest-rounds';

const id = (kind: number, index: number) =>
  `9a${kind}00000-0000-4000-8000-${String(index).padStart(12, '0')}`;
const [ownJob, coworkerJob, foreignJob] = [id(1, 1), id(1, 2), id(1, 3)];
const [ownItem, plainItem, coworkerItem, foreignItem, projectItem, predecessor] = [
  id(2, 1),
  id(2, 2),
  id(2, 3),
  id(2, 4),
  id(2, 5),
  id(2, 6),
];
const [photo, protocol] = [id(3, 1), id(3, 2)];
const [officeId, coworkerId, formerMemberId] = [id(4, 1), id(4, 2), id(4, 3)];
const now = '2026-10-01T08:00:00.000Z';
/** The transactions of the caller's tick and of a colleague's change right after it. */
const [tickedAt, laterAt] = ['2026-10-02T08:00:00.123456+00:00', '2026-10-02T08:00:00.200000+00:00'];
const inA = { organization_id: ORGANIZATION_A };

const item = (itemId: string, target: Record<string, unknown>) => ({
  id: itemId,
  ...inA,
  job_id: null,
  project_id: null,
  content: 'Pumpe tauschen',
  item_kind: 'checklist',
  requirement_state: 'required',
  group_label: null,
  notes: null,
  work_template_application_id: null,
  source_work_template_item_id: null,
  sort_order: 0,
  is_completed: false,
  completion_version: 3,
  created_by: officeId,
  last_status_changed_by: null,
  last_status_changed_at: String(now),
  created_at: now,
  updated_at: now,
  ...target,
});
const requirement = (requirementId: string, sortOrder: number, description: string) => ({
  id: requirementId,
  ...inA,
  instruction_item_id: ownItem,
  description,
  document_category: 'photo',
  sort_order: sortOrder,
});
const fulfillment = (index: number, requirementId: string, removedAt: string | null) => ({
  id: id(5, index),
  ...inA,
  evidence_requirement_id: requirementId,
  document_id: id(6, index),
  artifact_revision_id: null,
  version: 1,
  removed_at: removedAt,
});
const seed = () => ({
  jobs: [
    { id: ownJob, ...inA, project_id: null },
    { id: coworkerJob, ...inA, project_id: null },
    { id: foreignJob, organization_id: ORGANIZATION_B, project_id: null },
  ],
  job_assignments: [
    { id: id(7, 1), ...inA, job_id: ownJob, user_id: CALLER_ID },
    { id: id(7, 2), ...inA, job_id: ownJob, user_id: coworkerId },
    { id: id(7, 3), ...inA, job_id: coworkerJob, user_id: coworkerId },
    // The caller works for both organizations; this assignment counts only in the other one.
    { id: id(7, 4), organization_id: ORGANIZATION_B, job_id: foreignJob, user_id: CALLER_ID },
    // Named for the wrong organization, so it admits nobody.
    { id: id(7, 5), organization_id: ORGANIZATION_B, job_id: coworkerJob, user_id: CALLER_ID },
  ],
  job_instruction_items: [
    item(ownItem, { job_id: ownJob }),
    item(plainItem, { job_id: ownJob }),
    item(coworkerItem, { job_id: coworkerJob }),
    item(foreignItem, { job_id: foreignJob, organization_id: ORGANIZATION_B }),
    item(projectItem, { project_id: id(8, 1) }),
    { ...item(predecessor, { job_id: ownJob }), content: 'Anlage abschalten', is_completed: true },
  ],
  job_instruction_item_evidence_requirements: [
    requirement(protocol, 1, 'Protokoll'),
    requirement(photo, 0, 'Foto neue Pumpe'),
  ],
  job_instruction_item_evidence_fulfillments: [
    fulfillment(1, photo, null),
    fulfillment(2, protocol, '2026-10-02T08:00:00.000Z'),
  ],
  job_instruction_item_dependencies: [
    { ...inA, dependent_item_id: ownItem, predecessor_item_id: plainItem },
    { ...inA, dependent_item_id: ownItem, predecessor_item_id: predecessor },
  ],
});
const people = [
  { id: officeId, first_name: 'Bea', last_name: 'Büro', member: true },
  { id: CALLER_ID, first_name: 'Hanna', last_name: 'Handwerk', member: true },
  { id: formerMemberId, first_name: 'Erik', last_name: 'Ehemalig', member: false },
];

const world = installActionWorld({});
let writes = 0;
/** What another person changes right after the write, before the answer is read. */
let afterWrite: (row: ReturnType<typeof item>) => void = () => {};
let current = seed();
const database = new RoundCountingDatabase(current, (name, args) => {
  if (name === 'list_profile_references') {
    const ids = args.p_user_ids;
    assert.ok(Array.isArray(ids) && args.p_organization_id === ORGANIZATION_A);
    return {
      data: people
        .filter((person) => ids.includes(person.id))
        .map(({ member, ...person }) => ({
          ...person,
          email: `${person.first_name.toLowerCase()}@example.test`,
          avatar_path: `avatars/${person.first_name.toLowerCase()}.png`,
          is_member: member,
        })),
    };
  }
  assert.equal(name, 'set_instruction_item_completion');
  writes += 1;
  const row = current.job_instruction_items.find(
    (candidate) =>
      candidate.id === args.p_instruction_item_id && candidate.organization_id === args.p_organization_id,
  );
  assert.ok(row && args.p_actor_id === CALLER_ID);
  if (row.completion_version !== args.p_expected_version)
    return { error: { code: 'P0001', message: 'instruction_item_stale_version' } };
  if (row.is_completed !== args.p_is_completed) {
    Object.assign(row, {
      is_completed: args.p_is_completed,
      completion_version: row.completion_version + 1,
      last_status_changed_by: CALLER_ID,
      last_status_changed_at: tickedAt,
      updated_at: tickedAt,
    });
  }
  const version = row.completion_version;
  afterWrite(row);
  return { data: version };
});
mock.module('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => database.client() }));
const logged = spyOn(console, 'error').mockImplementation(() => undefined);
const { toggleJobInstructionItemCompletion } = await import('@/lib/jobs/instruction-items-actions');
const { readSavedInstructionItem } = await import('@/lib/jobs/instruction-item-hydration');

function reset(): void {
  current = seed();
  database.tables = current;
  database.reset();
  writes = 0;
  afterWrite = () => {};
  logged.mockClear();
}
async function tick(itemId: string) {
  reset();
  return toggleJobInstructionItemCompletion({ itemId, isCompleted: true });
}

const ITEM_READ = 'job_instruction_items';
const PEOPLE_READ = 'rpc/list_profile_references';
const TICK = 'rpc/set_instruction_item_completion';
const refused = (error: string) => ({ success: false, error });

// Three waits after the identity check: may the caller tick it, the write, and the saved item.
for (const role of ['employee', 'buero'] as const) {
  signInAs(world, role);
  const result = await tick(ownItem);
  assert.deepEqual(database.rounds, [[ITEM_READ], [TICK], [ITEM_READ, PEOPLE_READ]], role);
  assert.ok(result.success, JSON.stringify(result));
  const { item: saved } = result;
  assert.deepEqual([saved.isCompleted, saved.completionVersion], [true, 4]);
  assert.equal(result.tickedAt, tickedAt);
  assert.deepEqual(world.revalidations, [], `${role}: a tick answers with its row, never with a page`);
  // The office gets the people's contact details, a field worker their names only.
  const contact = (name: string) =>
    role === 'buero'
      ? { email: `${name}@example.test`, avatarPath: `avatars/${name}.png` }
      : { email: null, avatarPath: null };
  assert.deepEqual(
    [saved.creator, saved.lastStatusChangedByProfile],
    [
      { userId: officeId, firstName: 'Bea', lastName: 'Büro', ...contact('bea') },
      { userId: CALLER_ID, firstName: 'Hanna', lastName: 'Handwerk', ...contact('hanna') },
    ],
    role,
  );
  assert.deepEqual(saved.evidenceRequirements, [
    {
      id: photo,
      description: 'Foto neue Pumpe',
      documentCategory: 'photo',
      fulfillment: { id: id(5, 1), documentId: id(6, 1), artifactRevisionId: null, version: 1 },
    },
    // Its only fulfillment was removed.
    { id: protocol, description: 'Protokoll', documentCategory: 'photo', fulfillment: null },
  ]);
  // By label, as the list shows them, so the line does not change its order after a tick.
  assert.deepEqual(saved.predecessors, [
    { id: predecessor, content: 'Anlage abschalten' },
    { id: plainItem, content: 'Pumpe tauschen' },
  ]);
  assert.ok(!('jobs' in saved), 'the assignment never leaves the server');
}

// An item without evidence and predecessors never cost more requests than the seven and six of before.
for (const [role, before] of [
  ['employee', 7],
  ['buero', 6],
] as const) {
  signInAs(world, role);
  const result = await tick(plainItem);
  assert.ok(result.success);
  assert.deepEqual([result.item.evidenceRequirements, result.item.predecessors], [[], []]);
  assert.ok(database.requests.length <= before, `${role}: ${database.requests.length} requests`);
}

// A coworker's job, a project's list and another organization: one read, no write, nothing logged.
signInAs(world, 'employee');
for (const [itemId, error] of [
  [coworkerItem, 'not_authorized'],
  [projectItem, 'not_authorized'],
  [foreignItem, 'item_not_found'],
] as const) {
  assert.deepEqual(await tick(itemId), refused(error));
  assert.deepEqual(database.rounds, [[ITEM_READ]]);
  assert.equal(writes, 0, `${error}: a refused tick wrote`);
  assert.equal(logged.mock.calls.length, 0);
}
signInAs(world, 'buero');
assert.deepEqual(await tick(foreignItem), refused('item_not_found'));
assert.equal(writes, 0);
assert.ok((await tick(projectItem)).success, 'the office ticks an item of a project');

// Each request loses its connection in turn: one log line, its own code, and no write before the check.
signInAs(world, 'employee');
for (const [index, error, written] of [
  [0, 'load_failed', 0],
  [1, 'toggle_failed', 0],
  [2, 'fetch_failed', 1],
  [3, 'fetch_failed', 1],
] as const) {
  reset();
  database.failRequest = index;
  assert.deepEqual(
    await toggleJobInstructionItemCompletion({ itemId: ownItem, isCompleted: true }),
    refused(error),
  );
  assert.equal(writes, written);
  assert.deepEqual(
    logged.mock.calls.map(([, failure]) => failure),
    [{ code: '08006' }],
    `request ${index} logs its failure once`,
  );
}
// A part of the item that cannot be read fails the item; it is never shown without it.
for (const table of [
  'job_instruction_item_evidence_requirements',
  'job_instruction_item_evidence_fulfillments',
  'job_instruction_item_dependencies',
]) {
  reset();
  database.failingTables.add(table);
  assert.deepEqual(
    await toggleJobInstructionItemCompletion({ itemId: ownItem, isCompleted: true }),
    refused('fetch_failed'),
    table,
  );
}

// Somebody else changed the state between the write and the read: that person is named by the same
// rule, a former member without their email, for one more wait and still fewer requests than before.
signInAs(world, 'buero');
reset();
afterWrite = (row) => Object.assign(row, { last_status_changed_by: formerMemberId });
const overtaken = await toggleJobInstructionItemCompletion({ itemId: ownItem, isCompleted: true });
assert.ok(overtaken.success);
assert.deepEqual(
  [overtaken.item.lastStatusChangedByProfile?.lastName, overtaken.item.lastStatusChangedByProfile?.email],
  ['Ehemalig', null],
);
assert.deepEqual(database.rounds, [[ITEM_READ], [TICK], [ITEM_READ, PEOPLE_READ], [PEOPLE_READ]]);

// The answer names the caller's own transaction, never a colleague's that the read row already carries.
for (const [change, named] of [
  [{ content: 'Pumpe prüfen', updated_at: laterAt }, tickedAt],
  [{ completion_version: 5, last_status_changed_at: laterAt, updated_at: laterAt }, null],
] as const) {
  reset();
  afterWrite = (row) => Object.assign(row, change);
  const changed = await toggleJobInstructionItemCompletion({ itemId: ownItem, isCompleted: true });
  assert.ok(changed.success);
  assert.equal(changed.tickedAt, named);
}
// The step already had the wanted state, so the caller wrote nothing.
reset();
const unchanged = await toggleJobInstructionItemCompletion({ itemId: ownItem, isCompleted: false });
assert.ok(unchanged.success);
assert.equal(unchanged.tickedAt, null);

// Either read of the third wait fails then: a failure with its log line, although the people are read again.
for (const index of [2, 3]) {
  reset();
  afterWrite = (row) => Object.assign(row, { last_status_changed_by: formerMemberId });
  database.failRequest = index;
  assert.deepEqual(
    await toggleJobInstructionItemCompletion({ itemId: ownItem, isCompleted: true }),
    refused('fetch_failed'),
  );
  assert.equal(logged.mock.calls.length, 1);
}

// The office needs no assignment, so one that cannot be read stops only the field worker.
for (const [role, allowed] of [
  ['buero', true],
  ['employee', false],
] as const) {
  signInAs(world, role);
  reset();
  database.failingTables.add('job_assignments');
  const result = await toggleJobInstructionItemCompletion({ itemId: ownItem, isCompleted: true });
  assert.equal(result.success, allowed, role);
  assert.equal(writes, allowed ? 1 : 0, role);
}

// Somebody else deleted it: gone, not failed.
reset();
afterWrite = (row) => {
  current.job_instruction_items = current.job_instruction_items.filter((candidate) => candidate !== row);
};
assert.deepEqual(
  await toggleJobInstructionItemCompletion({ itemId: ownItem, isCompleted: true }),
  refused('item_not_found'),
);
assert.equal(logged.mock.calls.length, 0);

// The saved item is read inside the caller's organization, whatever id the write answered with.
reset();
assert.deepEqual(
  await readSavedInstructionItem(database.client(), ORGANIZATION_B, ownItem, []),
  refused('item_not_found'),
);
