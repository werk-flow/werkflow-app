'use server';

import type { ActionFailure, ActionResult } from '@/lib/action-result';
import { loggedRead } from '@/lib/data/read-request-cache';
import { revalidatePath } from 'next/cache';

import { createSupabaseAdminClient, type AdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';

import { authenticateAndAuthorize } from './auth';
import { sanitizeFieldInstructionItem, sanitizeFieldInstructionItems } from './field-work-pack';
import { readJobAssignmentOfUser, readOrganizationJob } from './job-access-reads';
import { workWriteFailure } from './write-refusals';
import { readSavedInstructionItem } from './instruction-item-hydration';
import {
  type CreateJobInstructionItemResult,
  type DeleteJobInstructionItemResult,
  type GetJobInstructionItemsResult,
  type JobInstructionItemRow,
  type ReorderJobInstructionItemsResult,
  type ToggleJobInstructionItemCompletionResult,
  type UpdateJobInstructionItemResult,
} from './types';
import { logError } from '@/lib/logging';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import {
  getHydratedInstructionItems,
  readInstructionItemRows,
  type InstructionListQuery,
} from './instruction-list-read';

// Boundary schemas: every argument is bounded before use. The detail limits
// mirror update_instruction_item_details, which rejects longer values.
const MAX_INSTRUCTION_ITEMS = 1000;
const instructionContentSchema = z.string().max(10_000);
const instructionItemIdsSchema = z.array(uuidSchema).max(MAX_INSTRUCTION_ITEMS);
const createProjectItemSchema = z.object({ projectId: uuidSchema, content: instructionContentSchema });
const reorderProjectItemsSchema = z.object({ projectId: uuidSchema, itemIds: instructionItemIdsSchema });
const createJobItemSchema = z.object({
  jobId: uuidSchema,
  content: instructionContentSchema,
  afterItemId: uuidSchema.nullish(),
});
const updateItemContentSchema = z.object({ itemId: uuidSchema, content: instructionContentSchema });
const itemTargetSchema = z.object({ itemId: uuidSchema });
const toggleItemSchema = z.object({ itemId: uuidSchema, isCompleted: z.boolean().optional() });
const reorderJobItemsSchema = z.object({ jobId: uuidSchema, itemIds: instructionItemIdsSchema });
const itemEvidenceSchema = z.array(
  z.object({
    id: uuidSchema,
    description: z.string().max(2000),
    documentCategory: z.string().max(100),
    sortOrder: z.number().int().min(0).max(MAX_INSTRUCTION_ITEMS),
  }),
);
const itemDetailValuesSchema = z.object({
  itemKind: z.enum(['task', 'checklist']),
  requirementState: z.enum(['required', 'optional']),
  groupLabel: z.string().max(120).nullish(),
  notes: z.string().max(2000).nullish(),
  evidence: itemEvidenceSchema.max(100),
  predecessorItemIds: instructionItemIdsSchema,
});
const itemDetailsSchema = itemDetailValuesSchema.extend({
  itemId: uuidSchema,
  // A template can put this many on one step (workTemplateDraftSchema); such a step can still be reduced.
  shown: itemDetailValuesSchema.extend({
    evidence: itemEvidenceSchema.max(500),
    fulfillmentIds: z.array(uuidSchema).max(500),
  }),
});

type AuthorizedJobContext =
  | {
      success: true;
      admin: AdminClient;
      jobId: string;
      orgId: string;
      userId: string;
      isManagerOrAbove: boolean;
    }
  | ActionFailure;

type AuthorizedItem = Pick<
  JobInstructionItemRow,
  'id' | 'is_completed' | 'completion_version' | 'created_by' | 'last_status_changed_by'
>;

type AuthorizedItemContext =
  | {
      success: true;
      admin: AdminClient;
      item: AuthorizedItem;
      orgId: string;
      userId: string;
      isManagerOrAbove: boolean;
    }
  | ActionFailure;

type CreateJobInstructionItemInput = {
  jobId: string;
  content: string;
  afterItemId?: string | null;
};

type UpdateJobInstructionItemInput = {
  itemId: string;
  content: string;
};

type DeleteJobInstructionItemInput = {
  itemId: string;
};

type ToggleJobInstructionItemCompletionInput = {
  itemId: string;
  isCompleted?: boolean;
};

type ReorderJobInstructionItemsInput = {
  jobId: string;
  itemIds: string[];
};

async function getAuthorizedJobContext(jobId: string): Promise<AuthorizedJobContext> {
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return auth;

  const admin = createSupabaseAdminClient();
  const { userId, orgId, isManagerOrAbove } = auth.context;

  const { data: job, error: jobError } = await readOrganizationJob(orgId, jobId);
  if (jobError) return { success: false, error: 'load_failed' };

  if (!job) {
    return { success: false, error: 'job_not_found' };
  }

  if (!isManagerOrAbove) {
    const { data: assignment, error: assignmentError } = await readJobAssignmentOfUser(orgId, jobId, userId);
    if (assignmentError) return { success: false, error: 'load_failed' };

    if (!assignment) {
      return { success: false, error: 'not_authorized' };
    }
  }

  return {
    success: true,
    admin,
    jobId: job.id,
    orgId,
    userId,
    isManagerOrAbove,
  };
}

const ITEM_STATE = 'id, is_completed, completion_version, created_by, last_status_changed_by';

/** The item in the caller's organization and, in the same read, whether a field worker is assigned to its job. */
async function getAuthorizedItemContext(itemId: string): Promise<AuthorizedItemContext> {
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return auth;

  const admin = createSupabaseAdminClient();
  const { userId, orgId, isManagerOrAbove } = auth.context;

  const items = admin.from('job_instruction_items');
  const { data, error: itemError } = await loggedRead(
    'getAuthorizedItemContext: job_instruction_items read failed',
    // The office needs no assignment, so its action never fails on one that cannot be read.
    isManagerOrAbove
      ? items.select(ITEM_STATE).eq('id', itemId).eq('organization_id', orgId).maybeSingle()
      : items
          .select(`${ITEM_STATE}, jobs(job_assignments(id))`)
          .eq('id', itemId)
          .eq('organization_id', orgId)
          .eq('jobs.job_assignments.organization_id', orgId)
          .eq('jobs.job_assignments.user_id', userId)
          .maybeSingle(),
  );
  if (itemError) return { success: false, error: 'load_failed' };
  const item: (AuthorizedItem & { jobs?: { job_assignments: unknown[] } | null }) | null = data;

  if (!item) {
    return { success: false, error: 'item_not_found' };
  }

  // A project-level item has no job, so no assignment authorizes a field worker.
  if (!isManagerOrAbove && !item.jobs?.job_assignments.length) {
    return { success: false, error: 'not_authorized' };
  }

  return {
    success: true,
    admin,
    item,
    orgId,
    userId,
    isManagerOrAbove,
  };
}

async function readInstructionItemIds(
  admin: AdminClient,
  orgId: string,
  owner: InstructionListQuery,
): Promise<string[] | null> {
  const rows = await readInstructionItemRows(admin, orgId, owner);
  return rows ? rows.map((row) => row.id) : null;
}

/**
 * Puts the whole list in the given order in one transaction; the function
 * refuses with invalid_reorder unless the ids are exactly the current list.
 */
async function persistInstructionItemOrder(
  admin: AdminClient,
  orgId: string,
  owner: InstructionListQuery,
  orderedIds: string[],
): Promise<ActionResult> {
  const { error } = await admin.rpc(
    'reorder_instruction_items',
    rpcArgs('reorder_instruction_items', {
      p_organization_id: orgId,
      p_job_id: owner.column === 'job_id' ? owner.id : null,
      p_project_id: owner.column === 'project_id' ? owner.id : null,
      p_item_ids: orderedIds,
    }),
  );
  if (error) {
    return workWriteFailure(
      'Failed to persist instruction item order:',
      error,
      ['invalid_reorder', 'job_not_found', 'project_not_found'],
      'reorder_failed',
    );
  }
  return { success: true };
}

function revalidateInstructionItemPaths() {
  revalidatePath('/auftraege', 'layout');
  revalidatePath('/mitarbeiter', 'layout');
}

async function getAuthorizedProjectContext(projectId: string) {
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return auth;
  if (!auth.context.isManagerOrAbove) return { success: false as const, error: 'not_authorized' };
  const admin = createSupabaseAdminClient();
  const { data: project, error: projectError } = await loggedRead(
    'getAuthorizedProjectContext: projects read failed',
    admin
      .from('projects')
      .select('id')
      .eq('id', projectId)
      .eq('organization_id', auth.context.orgId)
      .maybeSingle(),
  );
  if (projectError) return { success: false as const, error: 'load_failed' };
  if (!project) return { success: false as const, error: 'project_not_found' };
  return { success: true as const, admin, projectId, orgId: auth.context.orgId, userId: auth.context.userId };
}

export async function getProjectInstructionItems(
  rawProjectId: string,
): Promise<GetJobInstructionItemsResult> {
  const parsedProjectId = uuidSchema.safeParse(rawProjectId);
  if (!parsedProjectId.success) return { success: false as const, error: 'project_not_found' };
  const context = await getAuthorizedProjectContext(parsedProjectId.data);
  if (!context.success) return context;
  return getHydratedInstructionItems(context.admin, context.orgId, {
    column: 'project_id',
    id: context.projectId,
  });
}

export async function createProjectInstructionItem(rawInput: {
  projectId: string;
  content: string;
}): Promise<CreateJobInstructionItemResult> {
  const parsedInput = createProjectItemSchema.safeParse(rawInput);
  if (!parsedInput.success) return { success: false as const, error: 'invalid_input' };
  const input = parsedInput.data;
  const context = await getAuthorizedProjectContext(input.projectId);
  if (!context.success) return context;
  const content = input.content.trim();
  if (!content) return { success: false as const, error: 'content_required' };
  const currentIds = await readInstructionItemIds(context.admin, context.orgId, {
    column: 'project_id',
    id: input.projectId,
  });
  if (!currentIds) return { success: false as const, error: 'create_failed' };
  const { data: row, error } = await context.admin
    .from('job_instruction_items')
    .insert({
      organization_id: context.orgId,
      project_id: input.projectId,
      content,
      sort_order: currentIds.length,
      created_by: context.userId,
    })
    .select('*')
    .single();
  if (error || !row) {
    logError('Failed to create project instruction item:', error);
    return { success: false as const, error: 'create_failed' };
  }
  revalidateInstructionItemPaths();
  return readSavedInstructionItem(context.admin, context.orgId, row.id, [context.userId]);
}

export async function reorderProjectInstructionItems(rawInput: {
  projectId: string;
  itemIds: string[];
}): Promise<ReorderJobInstructionItemsResult> {
  const parsedInput = reorderProjectItemsSchema.safeParse(rawInput);
  if (!parsedInput.success) return { success: false as const, error: 'invalid_reorder' };
  const input = parsedInput.data;
  const context = await getAuthorizedProjectContext(input.projectId);
  if (!context.success) return context;
  const result = await persistInstructionItemOrder(
    context.admin,
    context.orgId,
    { column: 'project_id', id: input.projectId },
    input.itemIds,
  );
  if (!result.success) return result;
  revalidateInstructionItemPaths();
  return { success: true as const };
}

export async function getJobInstructionItems(rawJobId: string): Promise<GetJobInstructionItemsResult> {
  const parsedJobId = uuidSchema.safeParse(rawJobId);
  if (!parsedJobId.success) return { success: false, error: 'job_not_found' };
  const context = await getAuthorizedJobContext(parsedJobId.data);
  if (!context.success) return context;

  const list = await getHydratedInstructionItems(context.admin, context.orgId, {
    column: 'job_id',
    id: context.jobId,
  });
  if (!list.success || context.isManagerOrAbove) return list;
  return { success: true, items: sanitizeFieldInstructionItems(list.items) };
}

export async function createJobInstructionItem(
  rawInput: CreateJobInstructionItemInput,
): Promise<CreateJobInstructionItemResult> {
  const parsedInput = createJobItemSchema.safeParse(rawInput);
  if (!parsedInput.success) return { success: false, error: 'invalid_input' };
  const input = parsedInput.data;
  const context = await getAuthorizedJobContext(input.jobId);
  if (!context.success) return context;

  if (!context.isManagerOrAbove) {
    return { success: false, error: 'not_authorized' };
  }

  const content = input.content.trim();
  if (!content) {
    return { success: false, error: 'content_required' };
  }

  // One transaction: the insert after the named item and the renumbered list.
  const { data: createdItemId, error } = await context.admin.rpc(
    'create_job_instruction_item',
    rpcArgs('create_job_instruction_item', {
      p_organization_id: context.orgId,
      p_job_id: context.jobId,
      p_actor_id: context.userId,
      p_content: content,
      p_after_item_id: input.afterItemId ?? null,
    }),
  );

  if (error) {
    return workWriteFailure(
      'Failed to create instruction item:',
      error,
      ['job_not_found', 'content_required', 'item_not_found'],
      'create_failed',
    );
  }

  revalidateInstructionItemPaths();

  return readSavedInstructionItem(context.admin, context.orgId, createdItemId, [context.userId]);
}

export async function updateJobInstructionItemContent(
  rawInput: UpdateJobInstructionItemInput,
): Promise<UpdateJobInstructionItemResult> {
  const parsedInput = updateItemContentSchema.safeParse(rawInput);
  if (!parsedInput.success) return { success: false, error: 'invalid_input' };
  const input = parsedInput.data;
  const context = await getAuthorizedItemContext(input.itemId);
  if (!context.success) return context;

  if (!context.isManagerOrAbove) {
    return { success: false, error: 'not_authorized' };
  }

  const content = input.content.trim();
  if (!content) {
    return { success: false, error: 'content_required' };
  }

  const { data: row, error } = await context.admin
    .from('job_instruction_items')
    .update({
      content,
      updated_at: new Date().toISOString(),
    })
    .eq('organization_id', context.orgId)
    .eq('id', context.item.id)
    .select('*')
    .single();

  if (error || !row) {
    logError('Failed to update instruction item content:', error);
    return { success: false, error: 'update_failed' };
  }

  revalidateInstructionItemPaths();

  return readSavedInstructionItem(context.admin, context.orgId, row.id, [
    context.item.created_by,
    context.item.last_status_changed_by,
  ]);
}

export async function deleteJobInstructionItem(
  rawInput: DeleteJobInstructionItemInput,
): Promise<DeleteJobInstructionItemResult> {
  const parsedInput = itemTargetSchema.safeParse(rawInput);
  if (!parsedInput.success) return { success: false, error: 'invalid_input' };
  const input = parsedInput.data;
  const context = await getAuthorizedItemContext(input.itemId);
  if (!context.success) return context;

  if (!context.isManagerOrAbove) {
    return { success: false, error: 'not_authorized' };
  }

  // One transaction: the delete and the renumbered rest of the list.
  const { error } = await context.admin.rpc(
    'delete_instruction_item',
    rpcArgs('delete_instruction_item', { p_organization_id: context.orgId, p_item_id: context.item.id }),
  );

  if (error) {
    return workWriteFailure('Failed to delete instruction item:', error, ['item_not_found'], 'delete_failed');
  }

  revalidateInstructionItemPaths();
  return { success: true };
}

export async function toggleJobInstructionItemCompletion(
  rawInput: ToggleJobInstructionItemCompletionInput,
): Promise<ToggleJobInstructionItemCompletionResult & { tickedAt?: string | null }> {
  const parsedInput = toggleItemSchema.safeParse(rawInput);
  if (!parsedInput.success) return { success: false, error: 'invalid_input' };
  const input = parsedInput.data;
  const context = await getAuthorizedItemContext(input.itemId);
  if (!context.success) return context;

  const nextCompleted = input.isCompleted ?? !context.item.is_completed;
  const { data: savedVersion, error } = await context.admin.rpc('set_instruction_item_completion', {
    p_organization_id: context.orgId,
    p_actor_id: context.userId,
    p_instruction_item_id: context.item.id,
    p_expected_version: context.item.completion_version,
    p_is_completed: nextCompleted,
  });

  if (error) {
    // The function refuses an employee on finished, handed over or cancelled work.
    if (error.message.includes('instruction_item_not_authorized')) {
      return { success: false, error: 'not_authorized' };
    }
    logError('Failed to toggle instruction item completion:', error);
    const known = ['instruction_predecessor_incomplete', 'instruction_item_stale_version'].find((code) =>
      error.message.includes(code),
    );
    return { success: false, error: known ?? 'toggle_failed' };
  }

  // No revalidation: the answer is the saved row, and the page around the list shows nothing else of a
  // tick. What does show it follows its event (docs/technical/realtime-and-caching.md).

  // A tick names the caller; the state the item already had keeps who set it.
  const saved = await readSavedInstructionItem(context.admin, context.orgId, context.item.id, [
    context.item.created_by,
    context.item.last_status_changed_by,
    context.userId,
  ]);
  if (!saved.success) return saved;
  // The transaction of this tick; null when it changed nothing, or when somebody changed the state after it.
  const isOwnState =
    savedVersion > context.item.completion_version && savedVersion === saved.item.completionVersion;
  return {
    success: true,
    item: context.isManagerOrAbove ? saved.item : sanitizeFieldInstructionItem(saved.item),
    tickedAt: isOwnState ? saved.item.lastStatusChangedAt : null,
  };
}

export async function reorderJobInstructionItems(
  rawInput: ReorderJobInstructionItemsInput,
): Promise<ReorderJobInstructionItemsResult> {
  const parsedInput = reorderJobItemsSchema.safeParse(rawInput);
  if (!parsedInput.success) return { success: false, error: 'invalid_reorder' };
  const input = parsedInput.data;
  const context = await getAuthorizedJobContext(input.jobId);
  if (!context.success) return context;

  if (!context.isManagerOrAbove) {
    return { success: false, error: 'not_authorized' };
  }

  const reorderResult = await persistInstructionItemOrder(
    context.admin,
    context.orgId,
    { column: 'job_id', id: context.jobId },
    input.itemIds,
  );
  if (!reorderResult.success) {
    return reorderResult;
  }

  revalidateInstructionItemPaths();
  return { success: true };
}

type InstructionItemDetailValues = z.input<typeof itemDetailValuesSchema>;

/** `shown` holds the values the dialog opened with: `instruction_item_details_stale` when the step holds others. */
export async function updateInstructionItemDetails(
  rawInput: InstructionItemDetailValues & {
    itemId: string;
    shown: InstructionItemDetailValues & { fulfillmentIds: string[] };
  },
): Promise<UpdateJobInstructionItemResult> {
  const parsedInput = itemDetailsSchema.safeParse(rawInput);
  if (!parsedInput.success) return { success: false as const, error: 'instruction_item_details_invalid' };
  const input = parsedInput.data;
  const context = await getAuthorizedItemContext(input.itemId);
  if (!context.success) return context;
  if (!context.isManagerOrAbove) return { success: false as const, error: 'not_authorized' };
  const { error } = await context.admin.rpc(
    'update_shown_instruction_item_details',
    rpcArgs('update_shown_instruction_item_details', {
      p_organization_id: context.orgId,
      p_instruction_item_id: input.itemId,
      p_actor_id: context.userId,
      p_shown: {
        item_kind: input.shown.itemKind,
        requirement_state: input.shown.requirementState,
        group_label: input.shown.groupLabel ?? null,
        notes: input.shown.notes ?? null,
        evidence: input.shown.evidence.map((item) => ({
          id: item.id,
          description: item.description,
          document_category: item.documentCategory,
        })),
        predecessor_item_ids: input.shown.predecessorItemIds,
        fulfillment_ids: input.shown.fulfillmentIds,
      },
      p_item_kind: input.itemKind,
      p_requirement_state: input.requirementState,
      p_group_label: input.groupLabel ?? null,
      p_notes: input.notes ?? null,
      p_evidence: input.evidence.map((item) => ({
        id: item.id,
        description: item.description.trim(),
        document_category: item.documentCategory,
        sort_order: item.sortOrder,
      })),
      p_predecessor_item_ids: input.predecessorItemIds,
    }),
  );
  if (error) {
    const known = [
      'instruction_dependency_cycle',
      'instruction_dependency_self',
      'instruction_dependency_target_invalid',
      'instruction_item_details_invalid',
      'instruction_item_details_stale',
      'not_authorized',
    ].find((code) => error.message.includes(code));
    return { success: false as const, error: known ?? 'update_failed' };
  }
  revalidateInstructionItemPaths();
  return readSavedInstructionItem(context.admin, context.orgId, input.itemId, [
    context.item.created_by,
    context.item.last_status_changed_by,
  ]);
}
