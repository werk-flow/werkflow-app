import 'server-only';

import { createHash } from 'node:crypto';
import type { ActionResult } from '@/lib/action-result';
import { loggedRead } from '@/lib/data/read-request-cache';
import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import { headStorageObject, putStorageObject, readStorageObject, uploadStagingPath } from '@/lib/storage/r2';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { z } from '@/lib/zod';
import type { UploadState } from '@werkflow/contracts/uploads';
import { normalizeUploadTarget } from './access';
import { bindUploadPathToCreator } from './storage-path';
import { issueDocumentUploadTicket, registerDocumentUpload, type UploadPurpose } from './upload-core';
import { discardStagedUpload } from './write-support';

// A job photo a phone uploads (decision record 0010, the photo upload
// amendment). The device creates the document id once. The first ticket claims
// the id for the caller in storage, written only where no claim is, so exactly
// one person ever holds an id. The server derives the one key of the id from
// the organization, the id and the caller, so a renewed ticket signs the same
// key. The registration records its job and file name in the claim, again only
// once, and marks the claim registered when the database confirmed it. The
// claim outlives the document, so a resend after a deletion stays `replayed`.
// The database refuses an id whose document was permanently deleted, under the
// deletion's lock, so a resend racing the deletion never registers it again.

/**
 * The file name inside every photo key. The web's key names come from its
 * sanitizer, which never starts a name with `~`, so no web upload shares it.
 */
const JOB_PHOTO_KEY_NAME = '~foto';

/** How long a photo's signed PUT stays valid; a later upload asks for a new ticket for the same key. */
const JOB_PHOTO_UPLOAD_URL_SECONDS = 30 * 60;

const CLAIM_CONTENT_TYPE = 'text/plain';

function jobTarget(jobId: string) {
  return normalizeUploadTarget({ kind: 'job', jobId });
}

/** The caller's upload key of the id; the ticket signs its staging key. */
function photoUploadPath(caller: ActionContext, documentId: string): string {
  return bindUploadPathToCreator(`${caller.orgId}/${documentId}/${JOB_PHOTO_KEY_NAME}`, caller.userId);
}

type ClaimPart = 'owner' | 'request' | 'registered';

/** The claim of a document id: who holds it, what registers it, and whether the database confirmed that. */
function claimKey(caller: ActionContext, documentId: string, part: ClaimPart): string {
  return `${caller.orgId}/upload-claims/${documentId}/${part}`;
}

/** The text of a claim part, or null when it was never written. A failed read throws. */
async function readClaimPart(caller: ActionContext, documentId: string, part: ClaimPart) {
  try {
    const bytes = await readStorageObject({
      organizationId: caller.orgId,
      path: claimKey(caller, documentId, part),
    });
    return new TextDecoder().decode(bytes);
  } catch (error) {
    if (error instanceof Error && error.message === 'storage_object_missing') return null;
    throw error;
  }
}

/**
 * Writes a claim part only where none is, and answers the part the id holds
 * afterwards: this write's text, or the text of the write that came first.
 */
async function claimPartOnce(
  caller: ActionContext,
  documentId: string,
  part: ClaimPart,
  text: string,
): Promise<{ text: string | null; created: boolean }> {
  const stored = await putStorageObject({
    organizationId: caller.orgId,
    path: claimKey(caller, documentId, part),
    body: new TextEncoder().encode(text),
    contentType: CLAIM_CONTENT_TYPE,
    ifAbsent: true,
  });
  if (stored.created) return { text, created: true };
  return { text: await readClaimPart(caller, documentId, part), created: false };
}

/** A registration's content, without the file name in clear: the claim outlives the document. */
function registrationDigest(photo: { jobId: string; fileName: string }): string {
  return createHash('sha256')
    .update(JSON.stringify([photo.jobId, photo.fileName]))
    .digest('hex');
}

/**
 * The `request` part: the digest, then the time it was first asked for. Only
 * the previous release reads the time, so after a rollback it still parses a
 * claim this release wrote.
 */
function requestText(digest: string): string {
  return `${digest}\n${new Date().toISOString()}`;
}

/** The digest of a `request` part, its first line. */
function requestDigest(text: string | null): string | undefined {
  return text?.split('\n')[0];
}

async function isRegistered(caller: ActionContext, documentId: string): Promise<boolean> {
  return (await readClaimPart(caller, documentId, 'registered')) !== null;
}

/** Marks the claim registered and removes the staged bytes: the document holds its own copy. */
async function settleRegistration(caller: ActionContext, documentId: string): Promise<void> {
  try {
    await claimPartOnce(caller, documentId, 'registered', '');
  } catch (error) {
    // best-effort: the database confirmed the registration, and `readPhotoRegistration` still finds it,
    // also after a permanent deletion.
    logError('jobPhotoUpload: registered mark failed', error);
  }
  await discardStagedUpload(caller.orgId, photoUploadPath(caller, documentId));
}

/** Whether `path` is a copy registered from the caller's photo key of the id (`attemptStoragePath`). */
export function isThisPhotoCopy(caller: ActionContext, documentId: string, path: string): boolean {
  const folder = `${caller.orgId}/${documentId}/${caller.userId}/`;
  return (
    path.startsWith(folder) &&
    path.endsWith(`-${JOB_PHOTO_KEY_NAME}`) &&
    !path.slice(folder.length).includes('/')
  );
}

const permanentDeletionSchema = z.object({ storagePaths: z.array(z.string()) });

/**
 * What the id holds in the caller's organization: this claim's photo, another
 * document, or nothing. Only this claim's registration writes a first version
 * into the caller's photo folder of the id. A permanently deleted document
 * still answers, from its deletion's audit event. It only chooses the answer:
 * the database refuses to register a used or deleted id in any case.
 * Undefined when a read failed (logged).
 */
async function readPhotoRegistration(
  caller: ActionContext,
  documentId: string,
): Promise<'this_photo' | 'other' | 'none' | undefined> {
  const admin = createSupabaseAdminClient();
  const isThisPhoto = (path: string) => isThisPhotoCopy(caller, documentId, path);
  const { data: document, error } = await loggedRead(
    'jobPhotoUpload: document read failed',
    admin
      .from('documents')
      .select('storage_path, current_version_number')
      .eq('organization_id', caller.orgId)
      .eq('id', documentId)
      .maybeSingle(),
  );
  if (error) return undefined;
  if (document && document.current_version_number === 1)
    return isThisPhoto(document.storage_path) ? 'this_photo' : 'other';
  if (document) {
    // A new version moves the document's key; the first version keeps the registered one.
    const { data: first, error: versionError } = await loggedRead(
      'jobPhotoUpload: first version read failed',
      admin
        .from('document_versions')
        .select('storage_path')
        .eq('organization_id', caller.orgId)
        .eq('document_id', documentId)
        .eq('version_number', 1)
        .maybeSingle(),
    );
    if (versionError) return undefined;
    if (first) return isThisPhoto(first.storage_path) ? 'this_photo' : 'other';
    // No first version: the document was deleted between the reads, and its deletion event answers.
  }
  // The deletion removes the document and writes its event in one transaction, so a document read
  // that found nothing is followed by an event read that finds the deletion, if there was one.
  // A document id is deleted at most once, since the database refuses to register a used id. The
  // index of permanent deletions by organization and document id serves the read.
  const { data: deletion, error: deletionError } = await loggedRead(
    'jobPhotoUpload: deletion event read failed',
    admin
      .from('document_audit_events')
      .select('event_payload')
      .eq('organization_id', caller.orgId)
      .eq('event_type', 'permanently_deleted')
      .eq('event_payload->>documentId', documentId)
      .limit(1)
      .maybeSingle(),
  );
  if (deletionError) return undefined;
  if (!deletion) return 'none';
  const payload = permanentDeletionSchema.safeParse(deletion.event_payload);
  if (!payload.success) {
    logError('jobPhotoUpload: deletion event unreadable', payload.error);
    return undefined;
  }
  return payload.data.storagePaths.some(isThisPhoto) ? 'this_photo' : 'other';
}

/**
 * Whether the caller's claim of the id registered: its mark, or the evidence a
 * registration that could not mark the claim left. Undefined when a database
 * read failed (logged); a failed storage read throws.
 */
async function isClaimRegistered(caller: ActionContext, documentId: string): Promise<boolean | undefined> {
  if (await isRegistered(caller, documentId)) return true;
  if ((await readClaimPart(caller, documentId, 'request')) === null) return false;
  const registration = await readPhotoRegistration(caller, documentId);
  return registration === undefined ? undefined : registration === 'this_photo';
}

export type JobPhotoTicketError =
  | 'not_authorized'
  | 'job_not_found'
  | 'already_registered'
  | 'invalid_file'
  | 'load_failed'
  | 'ticket_failed';

type JobPhotoUploadTicketResult = ActionResult<
  { ticket: { documentId: string; uploadUrl: string; expiresAt: string } },
  JobPhotoTicketError
>;

/** The core's codes a photo ticket can end with, by meaning. */
const TICKET_ERRORS: Partial<Record<string, JobPhotoTicketError>> = {
  not_authorized: 'not_authorized',
  job_not_found: 'job_not_found',
  file_empty: 'invalid_file',
  file_too_large: 'invalid_file',
  load_failed: 'load_failed',
};

/**
 * A signed PUT for the caller's photo of a job they may document. The first
 * ticket of an id claims it; a later one renews the URL for the same key. A
 * registered id, or one another person claimed, gets no ticket.
 */
export async function reserveJobPhotoUpload(
  caller: ActionContext,
  request: { documentId: string; jobId: string; contentType: string; sizeBytes: number },
  purpose: UploadPurpose = 'document',
): Promise<JobPhotoUploadTicketResult> {
  const { documentId } = request;
  try {
    const owner = await readClaimPart(caller, documentId, 'owner');
    if (owner !== null && owner !== caller.userId) return { success: false, error: 'not_authorized' };
    if (owner !== null) {
      const registered = await isClaimRegistered(caller, documentId);
      if (registered === undefined) return { success: false, error: 'load_failed' };
      if (registered) return { success: false, error: 'already_registered' };
    }
  } catch (error) {
    logError('jobPhotoUpload: claim read failed', error);
    return { success: false, error: 'load_failed' };
  }

  const expiresAt = new Date(Date.now() + JOB_PHOTO_UPLOAD_URL_SECONDS * 1000).toISOString();
  const ticket = await issueDocumentUploadTicket(
    caller,
    {
      documentId,
      target: jobTarget(request.jobId),
      uploadPath: photoUploadPath(caller, documentId),
      mimeType: request.contentType,
      fileSizeBytes: request.sizeBytes,
      pinLength: true,
      expiresInSeconds: JOB_PHOTO_UPLOAD_URL_SECONDS,
    },
    purpose,
  );
  if (!ticket.success) return { success: false, error: TICKET_ERRORS[ticket.error] ?? 'ticket_failed' };

  // Claimed only after the job check, and only where no claim is: of two people racing for a new id,
  // one holds it, and the other's signed URL leads to a key no registration of theirs can use.
  try {
    const owner = await claimPartOnce(caller, documentId, 'owner', caller.userId);
    if (owner.text !== caller.userId) return { success: false, error: 'not_authorized' };
  } catch (error) {
    logError('jobPhotoUpload: claim write failed', error);
    return { success: false, error: 'ticket_failed' };
  }
  return { success: true, ticket: { documentId, uploadUrl: ticket.ticket.uploadUrl, expiresAt } };
}

type JobPhotoUploadStateResult = ActionResult<{ state: UploadState }, 'not_authorized' | 'load_failed'>;

/**
 * Where the caller's upload of the document id stands. The claim says whether
 * the caller holds the id and whether it registered; storage's head of the
 * staging key says whether bytes arrived. Another person's id is `not_authorized`.
 */
export async function readJobPhotoUploadState(
  caller: ActionContext,
  documentId: string,
): Promise<JobPhotoUploadStateResult> {
  try {
    const owner = await readClaimPart(caller, documentId, 'owner');
    if (owner === null) return { success: true, state: 'none' };
    if (owner !== caller.userId) return { success: false, error: 'not_authorized' };
    const registered = await isClaimRegistered(caller, documentId);
    if (registered === undefined) return { success: false, error: 'load_failed' };
    if (registered) return { success: true, state: 'registered' };
    const head = await headStorageObject({
      organizationId: caller.orgId,
      path: uploadStagingPath(caller.orgId, photoUploadPath(caller, documentId)),
    });
    return { success: true, state: head.exists && head.sizeBytes ? 'uploaded' : 'reserved' };
  } catch (error) {
    logError('jobPhotoUpload: upload state read failed', error);
    return { success: false, error: 'load_failed' };
  }
}

export type JobPhotoRegisterError =
  | 'uploader_changed'
  | 'not_authorized'
  | 'job_not_found'
  | 'upload_missing'
  | 'invalid_file'
  | 'idempotency_conflict'
  | 'load_failed'
  | 'register_failed';

type JobPhotoRegisterResult = ActionResult<{ replayed: boolean }, JobPhotoRegisterError>;

/** The core's codes a photo registration can end with, by meaning; any other is a failure to retry. */
const REGISTER_ERRORS: Partial<Record<string, JobPhotoRegisterError>> = {
  idempotency_conflict: 'idempotency_conflict',
  uploader_changed: 'uploader_changed',
  not_authorized: 'not_authorized',
  not_a_member: 'not_authorized',
  job_not_found: 'job_not_found',
  // Nothing was put to the key yet, or an empty body.
  file_missing: 'upload_missing',
  file_empty: 'upload_missing',
  file_too_large: 'invalid_file',
  load_failed: 'load_failed',
};

/**
 * Registers the caller's uploaded photo as a document of the job, once per
 * document id. The first registration fixes the id's job and file name; a
 * resend with them answers `replayed`, also after the job, its assignment or
 * the document went; with another job or file name it is an
 * `idempotency_conflict`. Another person's id is `not_authorized`.
 */
export async function registerJobPhoto(
  caller: ActionContext,
  photo: { documentId: string; jobId: string; uploaderId: string; fileName: string },
): Promise<JobPhotoRegisterResult> {
  if (photo.uploaderId !== caller.userId) return { success: false, error: 'uploader_changed' };
  const { documentId } = photo;
  let resend: boolean;
  try {
    const owner = await readClaimPart(caller, documentId, 'owner');
    if (owner === null) return { success: false, error: 'upload_missing' };
    if (owner !== caller.userId) return { success: false, error: 'not_authorized' };
    const digest = registrationDigest(photo);
    const requested = await claimPartOnce(caller, documentId, 'request', requestText(digest));
    if (requestDigest(requested.text) !== digest) return { success: false, error: 'idempotency_conflict' };
    if (await isRegistered(caller, documentId)) return { success: true, replayed: true };
    resend = !requested.created;
  } catch (error) {
    logError('jobPhotoUpload: claim read failed', error);
    return { success: false, error: 'load_failed' };
  }
  // An earlier try may have committed without marking the claim, and its document may be gone since.
  // Answering it here keeps a resend `replayed` after the assignment or the staged bytes went.
  if (resend) {
    const earlier = await readPhotoRegistration(caller, documentId);
    if (earlier === undefined) return { success: false, error: 'load_failed' };
    if (earlier === 'this_photo') {
      await settleRegistration(caller, documentId);
      return { success: true, replayed: true };
    }
  }

  // The staged bytes stay until the database answered: an unknown outcome copies them again on resend.
  const result = await registerDocumentUpload(caller, {
    documentId,
    target: jobTarget(photo.jobId),
    uploadPath: photoUploadPath(caller, documentId),
    originalFileName: photo.fileName,
    category: 'photo',
    expectedUploaderId: photo.uploaderId,
    callerSettlesStaging: true,
  });
  if (result.success) {
    await settleRegistration(caller, documentId);
    return { success: true, replayed: false };
  }
  if (result.error !== 'already_finalized') return refuseRegistration(caller, documentId, result.error);

  // The id is registered, now or before a permanent deletion: by this claim's earlier try, or by
  // another document, of this organization or another (document ids are unique across
  // organizations), which takes the id for good.
  const earlier = await readPhotoRegistration(caller, documentId);
  if (earlier === undefined) return { success: false, error: 'load_failed' };
  if (earlier !== 'this_photo') return refuseRegistration(caller, documentId, 'idempotency_conflict');
  await settleRegistration(caller, documentId);
  return { success: true, replayed: true };
}

/** Outcomes the device never resends: the staged bytes can never register, so they go. */
const FINAL_REFUSALS: ReadonlySet<JobPhotoRegisterError> = new Set([
  'not_authorized',
  'job_not_found',
  'invalid_file',
  'idempotency_conflict',
]);

async function refuseRegistration(
  caller: ActionContext,
  documentId: string,
  code: string,
): Promise<JobPhotoRegisterResult> {
  const error = REGISTER_ERRORS[code] ?? 'register_failed';
  if (FINAL_REFUSALS.has(error)) await discardStagedUpload(caller.orgId, photoUploadPath(caller, documentId));
  return { success: false, error };
}
