// Actual instruction list actions over the in-memory database: only managers
// change a list, a list of another organization is unreachable, and every
// change is one database function call for the caller's organization, which
// applies completely or not at all (supabase/tests/work_atomic_writes.sql).
// The function refuses the assigned employee a checklist change on finished
// work (supabase/tests/work_execution_boundaries.sql); the action returns
// that refusal as not_authorized.
import assert from 'node:assert/strict';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
import { embedWorkAccess } from './work-artifact-embeds';

const attemptKey = '90000000-0000-4000-8000-000000000311';
const jobId = '90000000-0000-4000-8000-000000000101';
const foreignJobId = '90000000-0000-4000-8000-000000000109';
const projectId = '90000000-0000-4000-8000-000000000201';
const foreignProjectId = '90000000-0000-4000-8000-000000000209';
const itemIds = ['90000000-0000-4000-8000-000000000301', '90000000-0000-4000-8000-000000000302'];
const foreignItemId = '90000000-0000-4000-8000-000000000309';
const now = '2026-10-01T08:00:00.000Z';

const itemRow = (
  id: string,
  organizationId: string,
  owner: { job_id: string | null; project_id: string | null },
  sortOrder: number,
): Record<string, unknown> => ({
  id,
  organization_id: organizationId,
  ...owner,
  content: 'Schritt',
  item_kind: 'checklist',
  requirement_state: 'required',
  sort_order: sortOrder,
  is_completed: false,
  completion_version: 0,
  evidence: [],
  dependencies: [],
  created_by: CALLER_ID,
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
  job_assignments: [{ organization_id: ORGANIZATION_A, job_id: jobId, user_id: CALLER_ID, id: 'assignment' }],
  job_instruction_items: [
    itemRow(itemIds[0] ?? '', ORGANIZATION_A, { job_id: jobId, project_id: null }, 0),
    itemRow(itemIds[1] ?? '', ORGANIZATION_A, { job_id: jobId, project_id: null }, 1),
    itemRow(foreignItemId, ORGANIZATION_B, { job_id: foreignJobId, project_id: null }, 0),
  ],
});
embedWorkAccess(world);
const actions = await import('@/lib/jobs/instruction-items-actions');
const reversed = [...itemIds].reverse();

// A field worker assigned to the job still cannot change its list.
signInAs(world, 'employee');
assert.deepEqual(await actions.reorderJobInstructionItems({ jobId, itemIds: reversed }), {
  success: false,
  error: 'not_authorized',
});
assert.deepEqual(await actions.createJobInstructionItem({ attemptKey, jobId, content: 'Neu' }), {
  success: false,
  error: 'not_authorized',
});
assert.deepEqual(await actions.deleteJobInstructionItem({ itemId: itemIds[0] ?? '' }), {
  success: false,
  error: 'not_authorized',
});

// A manager never reaches a list, a project or an item of another organization.
signInAs(world, 'buero');
assert.deepEqual(
  await actions.reorderJobInstructionItems({ jobId: foreignJobId, itemIds: [foreignItemId] }),
  {
    success: false,
    error: 'job_not_found',
  },
);
assert.deepEqual(
  await actions.reorderProjectInstructionItems({ projectId: foreignProjectId, itemIds: [foreignItemId] }),
  { success: false, error: 'project_not_found' },
);
assert.deepEqual(
  await actions.createJobInstructionItem({ attemptKey, jobId: foreignJobId, content: 'Neu' }),
  {
    success: false,
    error: 'job_not_found',
  },
);
assert.deepEqual(await actions.deleteJobInstructionItem({ itemId: foreignItemId }), {
  success: false,
  error: 'item_not_found',
});
assert.deepEqual(world.rpcCalls, [], 'a refused caller reaches no database function');

for (const key of [{}, { attemptKey: 'invalid' }]) {
  const input = { content: 'Step', ...key };
  const invalid = { success: false, error: 'invalid_input' };
  assert.deepEqual(
    await Reflect.apply(actions.createJobInstructionItem, null, [{ jobId, ...input }]),
    invalid,
  );
}

// Each change is one function call for the caller's organization and the verified list.
assert.deepEqual(await actions.reorderJobInstructionItems({ jobId, itemIds: reversed }), { success: true });
assert.deepEqual(await actions.reorderProjectInstructionItems({ projectId, itemIds: [] }), { success: true });
assert.deepEqual(await actions.deleteJobInstructionItem({ itemId: itemIds[0] ?? '' }), { success: true });
assert.deepEqual(world.rpcCalls, [
  {
    name: 'reorder_instruction_items',
    args: { p_organization_id: ORGANIZATION_A, p_job_id: jobId, p_project_id: null, p_item_ids: reversed },
  },
  {
    name: 'reorder_instruction_items',
    args: { p_organization_id: ORGANIZATION_A, p_job_id: null, p_project_id: projectId, p_item_ids: [] },
  },
  {
    name: 'delete_instruction_item',
    args: { p_organization_id: ORGANIZATION_A, p_item_id: itemIds[0] },
  },
]);

// A refusal the function names keeps its code; any other failure is the action's fallback.
world.rpc = () => ({ data: null, error: { message: 'invalid_reorder' } });
assert.deepEqual(await actions.reorderJobInstructionItems({ jobId, itemIds: [itemIds[0] ?? ''] }), {
  success: false,
  error: 'invalid_reorder',
});
world.rpc = () => ({ data: null, error: { message: 'item_not_found' } });
assert.deepEqual(
  await actions.createJobInstructionItem({ attemptKey, jobId, content: ' Neu ', afterItemId: foreignItemId }),
  {
    success: false,
    error: 'item_not_found',
  },
);
assert.deepEqual(world.rpcCalls.at(-1), {
  name: 'create_instruction_item_once',
  args: {
    p_organization_id: ORGANIZATION_A,
    p_job_id: jobId,
    p_project_id: null,
    p_attempt_key: attemptKey,
    p_actor_id: CALLER_ID,
    p_content: 'Neu',
    p_after_item_id: foreignItemId,
  },
});
world.rpc = () => ({ data: null, error: { message: 'attempt_changed' } });
assert.deepEqual(await actions.createProjectInstructionItem({ projectId, attemptKey, content: ' Step ' }), {
  success: false,
  error: 'attempt_changed',
});
assert.deepEqual(world.rpcCalls.at(-1), {
  name: 'create_instruction_item_once',
  args: {
    p_organization_id: ORGANIZATION_A,
    p_actor_id: CALLER_ID,
    p_attempt_key: attemptKey,
    p_job_id: null,
    p_project_id: projectId,
    p_content: 'Step',
    p_after_item_id: null,
  },
});
world.rpc = () => ({ data: null, error: { message: 'foreign key violation' } });
assert.deepEqual(await actions.createProjectInstructionItem({ projectId, attemptKey, content: 'Step' }), {
  success: false,
  error: 'create_failed',
});
assert.deepEqual(await actions.reorderJobInstructionItems({ jobId, itemIds: reversed }), {
  success: false,
  error: 'reorder_failed',
});
assert.deepEqual(await actions.deleteJobInstructionItem({ itemId: itemIds[1] ?? '' }), {
  success: false,
  error: 'delete_failed',
});
// Why a step stays reaches the office as its own answer.
for (const refusal of ['instruction_item_was_completed', 'instruction_item_is_referenced']) {
  world.rpc = () => ({ data: null, error: { message: refusal } });
  assert.deepEqual(await actions.deleteJobInstructionItem({ itemId: itemIds[1] ?? '' }), {
    success: false,
    error: refusal,
  });
}

// An assigned employee ticking an item of finished work: the function refuses,
// and the action answers with the shared refusal, not a generic failure.
signInAs(world, 'employee');
world.rpc = () => ({ data: null, error: { message: 'instruction_item_not_authorized' } });
assert.deepEqual(
  await actions.toggleJobInstructionItemCompletion({ itemId: itemIds[1] ?? '', isCompleted: true }),
  { success: false, error: 'not_authorized' },
);
assert.deepEqual(world.rpcCalls.at(-1), {
  name: 'set_instruction_item_completion',
  args: {
    p_organization_id: ORGANIZATION_A,
    p_actor_id: CALLER_ID,
    p_instruction_item_id: itemIds[1],
    p_expected_version: 0,
    p_is_completed: true,
  },
});

// An item of another organization is unknown, and the function is never called.
const callsBeforeForeignToggle = world.rpcCalls.length;
assert.deepEqual(await actions.toggleJobInstructionItemCompletion({ itemId: foreignItemId }), {
  success: false,
  error: 'item_not_found',
});
assert.equal(world.rpcCalls.length, callsBeforeForeignToggle, 'a foreign item reaches no database function');

// Each of these changes what the page around the list shows, so its answer renders the page. A tick
// changes its own row alone and answers with it: the page it was made on is never rendered for it.
signInAs(world, 'buero');
const createdId = itemIds[1] ?? '';
const evidenceId = '90000000-0000-4000-8000-000000000401';
const shown = {
  itemKind: 'checklist' as const,
  requirementState: 'required' as const,
  groupLabel: 'Bad',
  notes: null,
  evidence: [{ id: evidenceId, description: 'Foto ', documentCategory: 'photo', sortOrder: 0 }],
  predecessorItemIds: [itemIds[0] ?? ''],
  fulfillmentIds: ['90000000-0000-4000-8000-000000000501'],
};
const saveDetails = () =>
  actions.updateInstructionItemDetails({ ...shown, itemId: createdId, shown, notes: 'Neu', evidence: [] });
world.rpc = () => ({ data: createdId, error: null });
const changes = {
  reorderJobInstructionItems: () => actions.reorderJobInstructionItems({ jobId, itemIds: reversed }),
  reorderProjectInstructionItems: () => actions.reorderProjectInstructionItems({ projectId, itemIds: [] }),
  createJobInstructionItem: () => actions.createJobInstructionItem({ attemptKey, jobId, content: 'Neu' }),
  createProjectInstructionItem: () =>
    actions.createProjectInstructionItem({ attemptKey, projectId, content: 'Neu' }),
  updateJobInstructionItemContent: () =>
    actions.updateJobInstructionItemContent({ itemId: createdId, content: 'Neu' }),
  updateInstructionItemDetails: saveDetails,
  deleteJobInstructionItem: () => actions.deleteJobInstructionItem({ itemId: createdId }),
};
for (const [name, change] of Object.entries(changes)) {
  world.revalidations.length = 0;
  await change();
  assert.deepEqual(world.revalidations, ['/auftraege', '/mitarbeiter'], name);
}

// A save of the details names the values the dialog opened with, exactly as they were shown, and the
// refusal over other values reaches the caller. A tab from before that sends none and is refused.
world.rpc = () => ({ data: null, error: { message: 'instruction_item_details_stale' } });
assert.deepEqual(await saveDetails(), { success: false, error: 'instruction_item_details_stale' });
assert.deepEqual(world.rpcCalls.at(-1), {
  name: 'update_shown_instruction_item_details',
  args: {
    p_organization_id: ORGANIZATION_A,
    p_instruction_item_id: createdId,
    p_actor_id: CALLER_ID,
    p_shown: {
      item_kind: 'checklist',
      requirement_state: 'required',
      group_label: 'Bad',
      notes: null,
      evidence: [{ id: evidenceId, description: 'Foto ', document_category: 'photo' }],
      predecessor_item_ids: [itemIds[0]],
      fulfillment_ids: shown.fulfillmentIds,
    },
    p_item_kind: 'checklist',
    p_requirement_state: 'required',
    p_group_label: 'Bad',
    p_notes: 'Neu',
    p_evidence: [],
    p_predecessor_item_ids: [itemIds[0]],
  },
});
// The function refuses an actor whose access ended after the action's own check.
world.rpc = () => ({ data: null, error: { message: 'not_authorized' } });
assert.deepEqual(await saveDetails(), { success: false, error: 'not_authorized' });
// A template can put 500 pieces of evidence on one step, and the dialog can still take some away.
const crowded = Array.from({ length: 500 }, (_, sortOrder) => ({
  id: `90000000-0000-4000-8000-${String(sortOrder).padStart(12, '0')}`,
  description: 'Foto',
  documentCategory: 'photo',
  sortOrder,
}));
const callsBeforeReduction = world.rpcCalls.length;
await actions.updateInstructionItemDetails({
  ...shown,
  itemId: createdId,
  shown: { ...shown, evidence: crowded },
  evidence: crowded.slice(0, 100),
});
assert.equal(world.rpcCalls.length, callsBeforeReduction + 1, 'a crowded step can be reduced');
const callsBeforeOldTab = world.rpcCalls.length;
const oldTabInput = { ...shown, itemId: createdId };
assert.deepEqual(await Reflect.apply(actions.updateInstructionItemDetails, null, [oldTabInput]), {
  success: false,
  error: 'instruction_item_details_invalid',
});
assert.equal(world.rpcCalls.length, callsBeforeOldTab, 'a save without the opened values writes nothing');
