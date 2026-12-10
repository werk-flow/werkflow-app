'use server';

import { revalidatePath } from 'next/cache';

import type { ActionResult } from '@/lib/action-result';
import { PERSON_MEMORY_CAP_BYTES, noteBytes } from '@/lib/ai/memory/note';
import { logError } from '@/lib/logging';
import { resolveActionContextFor } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

// The person's own changes to their note for WerkFlow KI (werk-flow/werkflow-planning#538),
// from „Was WerkFlow KI sich merkt“: new text, or a kept version back. Only the
// caller's own note in the organization the page showed; save_person_memory
// rechecks their access and writes over the version they saw.

export type SavePersonMemoryResult = ActionResult<
  { version: number },
  | 'not_authenticated'
  | 'not_a_member'
  | 'invalid_input'
  | 'memory_changed'
  | 'memory_version_gone'
  | 'memory_too_large'
  | 'update_failed'
>;

const saveSchema = z.union([
  z.object({
    organizationId: uuidSchema,
    expectedVersion: z.number().int().min(0),
    content: z.string().refine((text) => noteBytes(text) <= PERSON_MEMORY_CAP_BYTES),
  }),
  z.object({
    organizationId: uuidSchema,
    expectedVersion: z.number().int().min(0),
    restoreVersion: z.number().int().positive(),
  }),
]);

const REFUSALS: Readonly<
  Record<string, 'not_a_member' | 'memory_changed' | 'memory_version_gone' | 'memory_too_large'>
> = {
  ai_actor_without_access: 'not_a_member',
  ai_memory_changed: 'memory_changed',
  ai_memory_version_not_found: 'memory_version_gone',
  ai_memory_too_large: 'memory_too_large',
};

/** Saves the caller's note as `content`, or as the text of one of its kept versions. */
export async function savePersonMemory(input: z.input<typeof saveSchema>): Promise<SavePersonMemoryResult> {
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
    if (refusal) return { success: false, error: refusal };
    logError('savePersonMemory: note write failed', error);
    return { success: false, error: 'update_failed' };
  }
  // The response renders the page, so its props carry the saved note.
  revalidatePath('/ki/gedaechtnis');
  return { success: true, version: data };
}
