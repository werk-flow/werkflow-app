import 'server-only';

import type { Json } from '@werkflow/database-types';
import { revalidatePath } from 'next/cache';
import { workWriteFailure } from '@/lib/jobs/write-refusals';
import type { ConvertRequestResult } from '@/lib/requests/types';
import type { AdminClient } from '@/lib/supabase/admin';

const REPEAT_REFUSALS = ['not_authorized', 'request_not_found', 'already_converted', 'attempt_changed'];

const repeatFailure = (error: { message: string }): ConvertRequestResult =>
  workWriteFailure(
    'convertedWorkOf: the first conversion was not read',
    error,
    REPEAT_REFUSALS,
    'load_failed',
  );

/**
 * A converted request answers a repeat of its conversion: the work the
 * conversion into `target` under `attemptKey` made, attempt_changed when it
 * sent something else, else already_converted. The conversion functions
 * decide it, here without new work to create. A repeat renders the request's
 * page again, as a first conversion does: the page waits for that render.
 */
export async function convertedWorkOf(
  admin: AdminClient,
  target: 'job' | 'project',
  attempt: { orgId: string; userId: string; requestId: string; attemptKey: string | undefined; sent: Json },
): Promise<ConvertRequestResult> {
  if (!attempt.attemptKey) return { success: false, error: 'already_converted' };
  const repeat = {
    p_organization_id: attempt.orgId,
    p_actor_id: attempt.userId,
    p_request_id: attempt.requestId,
    p_attempt_key: attempt.attemptKey,
    p_sent: attempt.sent,
  };
  if (target === 'job') {
    const { data, error } = await admin.rpc('convert_client_request_to_job_once', repeat);
    if (error) return repeatFailure(error);
    revalidatePath(`/anfragen/${attempt.requestId}`);
    return { success: true, target, jobId: data.id, jobNumber: data.job_number };
  }
  const { data, error } = await admin.rpc('convert_client_request_to_project_once', repeat);
  if (error) return repeatFailure(error);
  revalidatePath(`/anfragen/${attempt.requestId}`);
  return { success: true, target, projectId: data.id, projectNumber: data.project_number };
}
