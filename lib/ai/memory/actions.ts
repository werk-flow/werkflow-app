'use server';

import { revalidatePath } from 'next/cache';

import type { ActionResult } from '@/lib/action-result';
import {
  ORGANIZATION_DOCUMENTS,
  ORGANIZATION_MEMORY_CAP_BYTES,
  ORGANIZATION_MEMORY_PATH,
  PERSON_MEMORY_CAP_BYTES,
  noteBytes,
} from '@/lib/ai/memory/note';
import { logError } from '@/lib/logging';
import { type ActionContext, resolveActionContextFor } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

// Changes to WerkFlow KI's memory from its pages. The person's own note
// (werk-flow/werkflow-planning#538), from „Was WerkFlow KI sich merkt“: new
// text, or a kept version back, only the caller's own note in the organization
// the page showed. The organization's documents (#539), from the settings
// page: an Admin's or Büro member's own text or kept version, and their review
// of a change WerkFlow KI proposed. The database functions recheck access and
// role under their locks and write over the version the caller saw.

export type SaveMemoryResult = ActionResult<
  { version: number },
  | 'not_authenticated'
  | 'not_a_member'
  | 'not_authorized'
  | 'invalid_input'
  | 'memory_changed'
  | 'memory_version_gone'
  | 'memory_too_large'
  | 'update_failed'
>;

export type DecideMemoryProposalResult = ActionResult<
  { version: number },
  | 'not_authenticated'
  | 'not_a_member'
  | 'not_authorized'
  | 'invalid_input'
  | 'proposal_gone'
  | 'ai_disabled'
  | 'memory_changed'
  | 'memory_too_large'
  | 'update_failed'
>;

/** New text under `cap`, or a kept version back, over the version the caller saw. */
const writtenText = (cap: number) => ({
  organizationId: uuidSchema,
  expectedVersion: z.number().int().min(0),
  content: z.string().refine((text) => noteBytes(text) <= cap),
});
const keptVersion = {
  organizationId: uuidSchema,
  expectedVersion: z.number().int().min(0),
  restoreVersion: z.number().int().positive(),
};
const saveSchema = z.union([z.object(writtenText(PERSON_MEMORY_CAP_BYTES)), z.object(keptVersion)]);
const organizationDocument = { document: z.enum(ORGANIZATION_DOCUMENTS) };
const organizationSaveSchema = z.union([
  z.object({ ...writtenText(ORGANIZATION_MEMORY_CAP_BYTES), ...organizationDocument }),
  z.object({ ...keptVersion, ...organizationDocument }),
]);
const decideSchema = z.object({ organizationId: uuidSchema, proposalId: uuidSchema, approve: z.boolean() });

const REFUSALS: Readonly<
  Record<
    string,
    | 'not_a_member'
    | 'not_authorized'
    | 'memory_changed'
    | 'memory_version_gone'
    | 'memory_too_large'
    | 'proposal_gone'
    | 'ai_disabled'
  >
> = {
  ai_actor_without_access: 'not_a_member',
  not_authorized: 'not_authorized',
  ai_memory_changed: 'memory_changed',
  ai_memory_version_not_found: 'memory_version_gone',
  ai_memory_too_large: 'memory_too_large',
  ai_memory_proposal_not_found: 'proposal_gone',
  ai_disabled: 'ai_disabled',
};

/** Saves the caller's note as `content`, or as the text of one of its kept versions. */
export async function savePersonMemory(input: z.input<typeof saveSchema>): Promise<SaveMemoryResult> {
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await resolveActionContextFor(parsed.data.organizationId);
  if (!auth.success) return { success: false, error: auth.error };
  const { orgId, userId } = auth.context;
  const { data, error } = await createSupabaseAdminClient().rpc(
    'save_person_memory',
    rpcArgs('save_person_memory', {
      p_organization_id: orgId,
      p_user_id: userId,
      p_expected_version: parsed.data.expectedVersion,
      p_content: 'content' in parsed.data ? parsed.data.content : null,
      p_restore_version: 'restoreVersion' in parsed.data ? parsed.data.restoreVersion : null,
    }),
  );
  if (error) {
    const refusal = REFUSALS[error.message];
    // A version the retention job removed leaves the note's version as it was: the page reads its list again.
    if (refusal === 'memory_version_gone') revalidatePath('/ki/gedaechtnis');
    if (refusal && refusal !== 'proposal_gone' && refusal !== 'ai_disabled')
      return { success: false, error: refusal };
    logError('savePersonMemory: note write failed', error);
    return { success: false, error: 'update_failed' };
  }
  // The response renders the page, so its props carry the saved note.
  revalidatePath('/ki/gedaechtnis');
  return { success: true, version: data };
}

/** Admin and Büro of the organization the page showed; the database checks the role again under its lock. */
async function organizationManager(
  organizationId: string,
): Promise<{ context: ActionContext } | { error: 'not_authenticated' | 'not_a_member' | 'not_authorized' }> {
  const auth = await resolveActionContextFor(organizationId);
  if (!auth.success) return { error: auth.error };
  return auth.context.isManagerOrAbove ? { context: auth.context } : { error: 'not_authorized' };
}

/** Saves an organization document as `content`, or as the text of one of its kept versions. */
export async function saveOrganizationMemory(
  input: z.input<typeof organizationSaveSchema>,
): Promise<SaveMemoryResult> {
  const parsed = organizationSaveSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const manager = await organizationManager(parsed.data.organizationId);
  if ('error' in manager) return { success: false, error: manager.error };
  const { orgId, userId } = manager.context;
  const { data, error } = await createSupabaseAdminClient().rpc(
    'save_organization_memory',
    rpcArgs('save_organization_memory', {
      p_organization_id: orgId,
      p_user_id: userId,
      p_document: parsed.data.document,
      p_expected_version: parsed.data.expectedVersion,
      p_content: 'content' in parsed.data ? parsed.data.content : null,
      p_restore_version: 'restoreVersion' in parsed.data ? parsed.data.restoreVersion : null,
    }),
  );
  revalidatePath(ORGANIZATION_MEMORY_PATH);
  if (!error) return { success: true, version: data };
  const refusal = REFUSALS[error.message];
  if (refusal && refusal !== 'proposal_gone' && refusal !== 'ai_disabled')
    return { success: false, error: refusal };
  logError('saveOrganizationMemory: memory write failed', error);
  return { success: false, error: 'update_failed' };
}

/** Takes over or rejects a change WerkFlow KI proposed to an organization document. */
export async function decideOrganizationMemoryProposal(
  input: z.input<typeof decideSchema>,
): Promise<DecideMemoryProposalResult> {
  const parsed = decideSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const manager = await organizationManager(parsed.data.organizationId);
  if ('error' in manager) return { success: false, error: manager.error };
  const { orgId, userId } = manager.context;
  const { data, error } = await createSupabaseAdminClient().rpc(
    'decide_organization_memory_proposal',
    rpcArgs('decide_organization_memory_proposal', {
      p_organization_id: orgId,
      p_user_id: userId,
      p_proposal_id: parsed.data.proposalId,
      p_approve: parsed.data.approve,
    }),
  );
  // A refused review still renders the page: a decided proposal leaves it, a stale document shows.
  revalidatePath(ORGANIZATION_MEMORY_PATH);
  if (!error) return { success: true, version: data };
  const refusal = REFUSALS[error.message];
  if (refusal && refusal !== 'memory_version_gone') return { success: false, error: refusal };
  logError('decideOrganizationMemoryProposal: review failed', error);
  return { success: false, error: 'update_failed' };
}
