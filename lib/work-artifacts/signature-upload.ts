import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { loggedRead } from '@/lib/data/read-request-cache';
import { reserveJobPhotoUpload, type JobPhotoTicketError } from '@/lib/documents/job-photo-upload';
import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

// A customer signature of an Arbeitsnachweis is uploaded as a document before
// the decision references it. The server reserves the upload's document id
// for the artifact, so only this upload can later be discarded as an unused
// signature. The phone's reservation also names the exact revision the
// customer signed, and only a decision on that revision uses it.

type SignatureTarget = { kind: 'job'; jobId: string } | { kind: 'project'; projectId: string };

/** The work an artifact of the caller's organization documents; the upload goes to it. */
export async function readSignatureUploadTarget(
  context: ActionContext,
  artifactId: string,
): Promise<ActionResult<{ target: SignatureTarget }, 'load_failed' | 'work_artifact_not_found'>> {
  const { data: artifact, error } = await loggedRead(
    'readSignatureUploadTarget: work_artifacts read failed',
    createSupabaseAdminClient()
      .from('work_artifacts')
      .select('job_id, project_id')
      .eq('organization_id', context.orgId)
      .eq('id', artifactId)
      .maybeSingle(),
  );
  if (error) return { success: false, error: 'load_failed' };
  if (artifact?.job_id) return { success: true, target: { kind: 'job', jobId: artifact.job_id } };
  if (artifact?.project_id)
    return { success: true, target: { kind: 'project', projectId: artifact.project_id } };
  return { success: false, error: 'work_artifact_not_found' };
}

const WEB_RESERVATION_REFUSALS = [
  'work_artifact_not_found',
  'work_artifact_is_voided',
  'work_artifact_not_authorized',
] as const;

/** Reserves a document id the web's ticket issued for a signature of the artifact. */
export async function reserveSignatureUpload(
  context: ActionContext,
  reservation: { artifactId: string; documentId: string },
): Promise<ActionResult<object, (typeof WEB_RESERVATION_REFUSALS)[number] | 'work_artifact_action_failed'>> {
  const { error } = await createSupabaseAdminClient().rpc('reserve_work_artifact_signature_upload', {
    p_actor_id: context.userId,
    p_organization_id: context.orgId,
    p_artifact_id: reservation.artifactId,
    p_document_id: reservation.documentId,
  });
  if (!error) return { success: true };
  const known = WEB_RESERVATION_REFUSALS.find((code) => code === error.message);
  if (known) return { success: false, error: known };
  logError('reserveSignatureUpload: reservation failed', error);
  return { success: false, error: 'work_artifact_action_failed' };
}

/** Every refusal of the revision reservation, by its database code. */
const REVISION_RESERVATION_REFUSALS = [
  'work_artifact_not_found',
  'work_artifact_not_authorized',
  'work_artifact_is_voided',
  'work_artifact_action_requires_current_revision',
  'work_artifact_customer_action_requires_customer_visibility',
  'work_artifact_customer_decision_recorded',
  'work_artifact_signature_upload_taken',
] as const;

export type PhoneSignatureTicketError =
  | JobPhotoTicketError
  | (typeof REVISION_RESERVATION_REFUSALS)[number]
  | 'work_artifact_action_failed';

type PhoneSignatureTicketResult = ActionResult<
  { ticket: { documentId: string; uploadUrl: string; expiresAt: string } },
  PhoneSignatureTicketError
>;

/**
 * A phone's signature upload: the device-made document id gets the job photo
 * ticket of the artifact's job, then is reserved for the revision the customer
 * signs, so it uploads and registers as a photo of that job. The photo claim
 * comes first: an id another person holds is refused before any reservation
 * is written. A renewed ticket finds both. A revision the caller may not
 * record a decision on gets no ticket, and neither does an artifact of another job.
 */
export async function createPhoneSignatureUploadTicket(
  context: ActionContext,
  request: {
    documentId: string;
    jobId: string;
    contentType: string;
    sizeBytes: number;
    signature: { artifactId: string; revisionId: string };
  },
): Promise<PhoneSignatureTicketResult> {
  const target = await readSignatureUploadTarget(context, request.signature.artifactId);
  if (!target.success) return target;
  // The phone documents jobs; a project's Arbeitsnachweis, or another job's, is not this upload's.
  if (target.target.kind !== 'job' || target.target.jobId !== request.jobId)
    return { success: false, error: 'work_artifact_not_found' };
  const ticket = await reserveJobPhotoUpload(context, request);
  if (!ticket.success) return ticket;
  const { error } = await createSupabaseAdminClient().rpc('reserve_work_artifact_revision_signature_upload', {
    p_actor_id: context.userId,
    p_organization_id: context.orgId,
    p_artifact_id: request.signature.artifactId,
    p_revision_id: request.signature.revisionId,
    p_document_id: request.documentId,
  });
  if (error) {
    const known = REVISION_RESERVATION_REFUSALS.find((code) => code === error.message);
    if (known) return { success: false, error: known };
    logError('createPhoneSignatureUploadTicket: reservation failed', error);
    return { success: false, error: 'work_artifact_action_failed' };
  }
  return ticket;
}
