import 'server-only';

import { createHash } from 'node:crypto';
import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import {
  copyStagedUpload,
  headStorageObject,
  putStorageObject,
  readStorageObject,
  uploadStagingPath,
} from '@/lib/storage/r2';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { UploadState } from '@werkflow/contracts/uploads';
import { normalizeUploadTarget } from './access';
import { readDocumentStoragePath } from './reads';
import { bindUploadPathToCreator } from './storage-path';
import { issueDocumentUploadTicket, registerDocumentUpload } from './upload-core';
import { discardStagedUpload } from './write-support';

// A job photo a phone uploads (decision record 0010, the photo upload
// amendment). The device creates the document id once. The first ticket claims
// the id for the caller in storage, written only where no claim is, so exactly
// one person ever holds an id. The server derives the one key of the id from
// the organization, the id and the caller, so a renewed ticket signs the same
// key. The registration records its job and file name in the claim, again only
// once, and marks the claim registered when the database confirmed it. The
// claim outlives the document, so a resend after a deletion stays `replayed`.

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
): Promise<string | null> {
  const stored = await putStorageObject({
    organizationId: caller.orgId,
    path: claimKey(caller, documentId, part),
    body: new TextEncoder().encode(text),
    contentType: CLAIM_CONTENT_TYPE,
    ifAbsent: true,
  });
  return stored.created ? text : readClaimPart(caller, documentId, part);
}

/** A registration's content, without the file name in clear: the claim outlives the document. */
function registrationDigest(photo: { jobId: string; fileName: string }): string {
  return createHash('sha256')
    .update(JSON.stringify([photo.jobId, photo.fileName]))
    .digest('hex');
}

async function isRegistered(caller: ActionContext, documentId: string): Promise<boolean> {
  return (await readClaimPart(caller, documentId, 'registered')) !== null;
}

/** Marks the claim registered and removes the staged bytes: the document holds its own copy. */
async function settleRegistration(caller: ActionContext, documentId: string): Promise<void> {
  try {
    await claimPartOnce(caller, documentId, 'registered', '');
  } catch (error) {
    // best-effort: the database confirmed the registration; its documents row still answers a resend `replayed`.
    logError('jobPhotoUpload: registered mark failed', error);
  }
  await discardStagedUpload(caller.orgId, photoUploadPath(caller, documentId));
}

/** Whether the organization holds a document with the id; undefined when the read failed (logged). */
async function documentExists(caller: ActionContext, documentId: string): Promise<boolean | undefined> {
  const path = await readDocumentStoragePath({ ...caller, admin: createSupabaseAdminClient() }, documentId);
  return path === undefined ? undefined : path !== null;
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
): Promise<JobPhotoUploadTicketResult> {
  const { documentId } = request;
  try {
    const owner = await readClaimPart(caller, documentId, 'owner');
    if (owner !== null && owner !== caller.userId) return { success: false, error: 'not_authorized' };
    if (owner !== null && (await isRegistered(caller, documentId)))
      return { success: false, error: 'already_registered' };
  } catch (error) {
    logError('jobPhotoUpload: claim read failed', error);
    return { success: false, error: 'load_failed' };
  }

  const expiresAt = new Date(Date.now() + JOB_PHOTO_UPLOAD_URL_SECONDS * 1000).toISOString();
  const ticket = await issueDocumentUploadTicket(caller, {
    documentId,
    target: jobTarget(request.jobId),
    uploadPath: photoUploadPath(caller, documentId),
    mimeType: request.contentType,
    fileSizeBytes: request.sizeBytes,
    expiresInSeconds: JOB_PHOTO_UPLOAD_URL_SECONDS,
  });
  if (!ticket.success) return { success: false, error: TICKET_ERRORS[ticket.error] ?? 'ticket_failed' };

  // Claimed only after the job check, and only where no claim is: of two people racing for a new id,
  // one holds it, and the other's signed URL leads to a key no registration of theirs can use.
  try {
    const owner = await claimPartOnce(caller, documentId, 'owner', caller.userId);
    if (owner !== caller.userId) return { success: false, error: 'not_authorized' };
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
    if (await isRegistered(caller, documentId)) return { success: true, state: 'registered' };
    // A registration that committed but could not mark the claim still left its row.
    if ((await readClaimPart(caller, documentId, 'request')) !== null) {
      const exists = await documentExists(caller, documentId);
      if (exists === undefined) return { success: false, error: 'load_failed' };
      if (exists) return { success: true, state: 'registered' };
    }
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
  try {
    const owner = await readClaimPart(caller, documentId, 'owner');
    if (owner === null) return { success: false, error: 'upload_missing' };
    if (owner !== caller.userId) return { success: false, error: 'not_authorized' };
    const digest = registrationDigest(photo);
    if ((await claimPartOnce(caller, documentId, 'request', digest)) !== digest)
      return { success: false, error: 'idempotency_conflict' };
    if (await isRegistered(caller, documentId)) return { success: true, replayed: true };
  } catch (error) {
    logError('jobPhotoUpload: claim read failed', error);
    return { success: false, error: 'load_failed' };
  }

  // The staged bytes stay until the database answered: an unknown outcome copies them again on resend.
  const result = await registerDocumentUpload(caller, {
    documentId,
    target: jobTarget(photo.jobId),
    uploadPath: photoUploadPath(caller, documentId),
    originalFileName: photo.fileName,
    category: 'photo',
    expectedUploaderId: photo.uploaderId,
    keepStaging: copyStagedUpload,
  });
  if (result.success) {
    await settleRegistration(caller, documentId);
    return { success: true, replayed: false };
  }
  if (result.error !== 'already_finalized') {
    const error = REGISTER_ERRORS[result.error] ?? 'register_failed';
    // Bytes over the limit never register; the device needs a new photo, not a resend.
    if (error === 'invalid_file')
      await discardStagedUpload(caller.orgId, photoUploadPath(caller, documentId));
    return { success: false, error };
  }

  // The id is registered. In the caller's organization it is this claim's earlier registration;
  // anywhere else (document ids are unique across organizations) the id is taken for good.
  const exists = await documentExists(caller, documentId);
  if (exists === undefined) return { success: false, error: 'load_failed' };
  if (!exists) return { success: false, error: 'idempotency_conflict' };
  await settleRegistration(caller, documentId);
  return { success: true, replayed: true };
}
