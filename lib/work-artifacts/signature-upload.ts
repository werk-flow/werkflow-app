import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { loggedRead } from '@/lib/data/read-request-cache';
import {
  isThisPhotoCopy,
  reserveJobPhotoUpload,
  type JobPhotoTicketError,
} from '@/lib/documents/job-photo-upload';
import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import { deleteStorageObjects } from '@/lib/storage/r2';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { revalidateWorkEvidenceViews } from './revalidate';
import { discardSignatureUpload, type SignatureDiscardError } from './signature-discard';
import { authorizeWorkArtifactTarget } from './target-access';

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
  const ticket = await reserveJobPhotoUpload(context, request, 'revision-signature');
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

const refused = { success: false, error: 'not_authorized' } as const;
const unavailable = { success: false, error: 'load_failed' } as const;
type PhoneDiscard = ActionResult<{ replayed: boolean }, SignatureDiscardError | 'load_failed'>;

async function checkSignatureJob(context: ActionContext, artifactId: string) {
  const read = await readSignatureUploadTarget(context, artifactId);
  if (!read.success) return read.error === 'load_failed' ? unavailable : refused;
  if (read.target.kind !== 'job') return refused;
  return authorizeWorkArtifactTarget(context, { targetType: 'job', targetId: read.target.jobId });
}

const discardEvent = z.object({ artifactId: uuidSchema, storagePaths: z.array(z.string()).length(1) });

/**
 * The transaction deletes the reservation too. Only its audit event proves a repeat.
 * A lost database answer or a storage failure can leave the file, so finish the
 * idempotent storage delete against the exact copy the transaction removed.
 */
async function replaySignatureDiscard(context: ActionContext, documentId: string): Promise<PhoneDiscard> {
  const { data: event, error } = await loggedRead(
    'replaySignatureDiscard: audit read failed',
    createSupabaseAdminClient()
      .from('document_audit_events')
      .select('event_payload')
      .eq('organization_id', context.orgId)
      .eq('actor_id', context.userId)
      .eq('event_type', 'permanently_deleted')
      .eq('event_payload->>documentId', documentId)
      .eq('event_payload->>reason', 'discarded_signature_upload')
      .maybeSingle(),
  );
  if (error) return unavailable;
  if (!event) return refused;
  const parsed = discardEvent.safeParse(event.event_payload);
  if (!parsed.success) {
    logError('replaySignatureDiscard: unreadable audit event', parsed.error);
    return unavailable;
  }
  const { artifactId, storagePaths } = parsed.data;
  if (!storagePaths[0] || !isThisPhotoCopy(context, documentId, storagePaths[0])) return refused;
  const access = await checkSignatureJob(context, artifactId);
  if (!access.success) return access;
  await deleteStorageObjects({ organizationId: context.orgId, paths: storagePaths });
  return { success: true, replayed: true };
}

export async function discardPhoneSignature(
  context: ActionContext,
  documentId: string,
): Promise<PhoneDiscard> {
  const admin = createSupabaseAdminClient();
  const { data: reservation, error } = await loggedRead(
    'discardPhoneSignature: reservation read failed',
    admin
      .from('work_artifact_signature_uploads')
      .select('artifact_id')
      .eq('organization_id', context.orgId)
      .eq('document_id', documentId)
      .eq('created_by', context.userId)
      .not('revision_id', 'is', null)
      .maybeSingle(),
  );
  if (error) return unavailable;
  if (!reservation) return replaySignatureDiscard(context, documentId);
  const access = await checkSignatureJob(context, reservation.artifact_id);
  if (!access.success) return access;

  // A ticket alone has no registered file and would leave no deletion event.
  const { data: document, error: documentError } = await loggedRead(
    'discardPhoneSignature: document read failed',
    admin
      .from('documents')
      .select('storage_path')
      .eq('organization_id', context.orgId)
      .eq('id', documentId)
      .eq('uploaded_by', context.userId)
      .eq('category', 'photo')
      .maybeSingle(),
  );
  if (documentError) return unavailable;
  if (!document) return replaySignatureDiscard(context, documentId);
  if (!isThisPhotoCopy(context, documentId, document.storage_path)) return refused;

  const result = await discardSignatureUpload(context, documentId);
  if (!result.success)
    return result.error === 'not_authorized' ? replaySignatureDiscard(context, documentId) : result;
  revalidateWorkEvidenceViews();
  if (!result.storagePath) return replaySignatureDiscard(context, documentId);
  await deleteStorageObjects({ organizationId: context.orgId, paths: [result.storagePath] });
  return { success: true, replayed: false };
}
