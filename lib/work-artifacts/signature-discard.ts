import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

export type SignatureDiscardError =
  | 'not_authorized'
  | 'work_artifact_signature_in_use'
  | 'document_retained'
  | 'work_artifact_signature_cleanup_failed';

/** The web and phone share the audited delete. Only this call decides usage, under the document lock. */
export async function discardSignatureUpload(
  context: ActionContext,
  documentId: string,
): Promise<ActionResult<{ storagePath: string | null }, SignatureDiscardError>> {
  const { data: storagePath, error } = await createSupabaseAdminClient().rpc(
    'discard_work_artifact_signature_upload',
    { p_actor_id: context.userId, p_organization_id: context.orgId, p_document_id: documentId },
  );
  if (!error) return { success: true, storagePath };
  if (error.message === 'work_artifact_signature_in_use') return { success: false, error: error.message };
  if (error.message === 'work_artifact_signature_not_discardable')
    return { success: false, error: 'not_authorized' };
  if (
    error.code === 'P0001' &&
    (error.message === 'document_filed' || error.message === 'retention_period_running')
  )
    return { success: false, error: 'document_retained' };
  logError('discardSignatureUpload: discard failed', error);
  return { success: false, error: 'work_artifact_signature_cleanup_failed' };
}
