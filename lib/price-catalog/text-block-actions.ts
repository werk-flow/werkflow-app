'use server';

import { revalidatePath } from 'next/cache';

import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import { resolveManagerContext } from '@/lib/org/manager-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import {
  saveTextBlockSchema,
  setTextBlockArchivedSchema,
  type SaveTextBlockInput,
  type SetTextBlockArchivedInput,
} from './action-schemas';

// Admin and Büro keep the Textbausteine. Every action resolves the caller's
// organization and manager role on the server and passes only those; the
// database function checks the actor again and refuses every id outside the
// organization (supabase/migrations/20271105140000_keep_textbausteine_for_offers.sql).
// Inserting one into an offer copies its text in the editor; no action writes an offer.

const TEXT_BLOCKS_PATH = '/angebote/textbausteine';

// The refusals save_offer_text_block raises.
const saveRefusal = writeRefusalFor(
  new Set(['not_authorized', 'text_block_not_found', 'text_block_changed']),
);
const savedSchema = z.object({
  textBlockId: uuidSchema,
  version: z.number().int().positive(),
  /** The row's transaction stamp, so the saving tab knows the Realtime echo of this save. */
  updatedAt: z.string(),
});

/**
 * Creates a Textbaustein, or saves the next version of one at the version its
 * form was filled from, in one database call; an archived one stays archived. Offers that copied
 * its text keep it. A repeat under the same key answers the first save.
 */
export async function saveTextBlock(
  rawInput: SaveTextBlockInput,
): Promise<ActionResult<{ textBlockId: string; version: number; updatedAt: string }>> {
  const parsed = saveTextBlockSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  try {
    const caller = await resolveManagerContext();
    if (!caller.success) return caller;
    const { orgId, userId } = caller.context;
    // Another tab may have switched the active organization since the form was rendered.
    if (orgId !== input.organizationId) return { success: false, error: 'organization_changed' };
    const { data, error } = await createSupabaseAdminClient().rpc(
      'save_offer_text_block',
      rpcArgs('save_offer_text_block', {
        p_actor_id: userId,
        p_organization_id: orgId,
        p_text_block_id: input.textBlockId,
        p_expected_version: input.expectedVersion,
        p_attempt_key: input.attemptKey,
        p_kind: input.kind,
        p_name: input.name,
        p_body: input.body,
      }),
    );
    const saved = savedSchema.safeParse(data);
    if (error || !saved.success) {
      return saveRefusal(error, 'save_failed', 'saveTextBlock: save_offer_text_block failed');
    }
    revalidatePath(TEXT_BLOCKS_PATH);
    return { success: true, ...saved.data };
  } catch (error) {
    logError('saveTextBlock: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}

/**
 * Archives or restores a Textbaustein. A repeat of the recorded state succeeds.
 * A change answers the row's transaction stamp, so the tab knows its Realtime echo.
 */
export async function setTextBlockArchived(
  rawInput: SetTextBlockArchivedInput,
): Promise<ActionResult<{ textBlockId: string; updatedAt: string | null }>> {
  const parsed = setTextBlockArchivedSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  try {
    const caller = await resolveManagerContext();
    if (!caller.success) return caller;
    const { orgId, userId } = caller.context;
    const admin = createSupabaseAdminClient();
    const changed = admin
      .from('offer_text_blocks')
      .update({ archived_at: input.archived ? new Date().toISOString() : null, updated_by: userId })
      .eq('organization_id', orgId)
      .eq('id', input.textBlockId);
    // Only a Textbaustein in the other state changes, so a repeat keeps the first archive time.
    const { data, error } = await (
      input.archived ? changed.is('archived_at', null) : changed.not('archived_at', 'is', null)
    ).select('id, updated_at');
    if (error) {
      logError('setTextBlockArchived: update failed', error);
      return { success: false, error: 'save_failed' };
    }
    if (data.length === 0) {
      const existing = await admin
        .from('offer_text_blocks')
        .select('id')
        .eq('organization_id', orgId)
        .eq('id', input.textBlockId)
        .maybeSingle();
      if (existing.error) {
        logError('setTextBlockArchived: text block read failed', existing.error);
        return { success: false, error: 'load_failed' };
      }
      if (!existing.data) return { success: false, error: 'text_block_not_found' };
    }
    // Another session may have made the change: this caller's view still needs the new state.
    revalidatePath(TEXT_BLOCKS_PATH);
    return { success: true, textBlockId: input.textBlockId, updatedAt: data[0]?.updated_at ?? null };
  } catch (error) {
    logError('setTextBlockArchived: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}
