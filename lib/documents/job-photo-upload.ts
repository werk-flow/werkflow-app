import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { loggedRead } from '@/lib/data/read-request-cache';
import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import {
  headStorageObject,
  listStorageObjectPaths,
  putStorageObject,
  uploadStagingPath,
} from '@/lib/storage/r2';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { z } from '@/lib/zod';
import type { UploadState } from '@werkflow/contracts/uploads';
import { normalizeUploadTarget } from './access';
import { documentUploadPath, issueDocumentUploadTicket, registerDocumentUpload } from './upload-core';

// A job photo a phone uploads (decision record 0010, the photo upload
// amendment). The device creates the document id once. The server derives the
// one key of that id from the organization, the id and the caller, so a
// renewed ticket signs the same key and never a second one. The ticket stores
// an empty placeholder at the staging key, only where no object is: the upload
// state tells `reserved` from `uploaded` by the size storage reports for that
// key, never by what the device declared. Registration goes through the same
// core as the web's upload, and a document id registers once.

/** The file name inside every photo key: the device's name is the document's name, never part of a key. */
const JOB_PHOTO_KEY_NAME = 'foto';

/** How long a photo's signed PUT stays valid; a later upload asks for a new ticket for the same key. */
const JOB_PHOTO_UPLOAD_URL_SECONDS = 30 * 60;

const EMPTY_PLACEHOLDER = new Uint8Array(0);

function jobTarget(jobId: string) {
  return normalizeUploadTarget({ kind: 'job', jobId });
}

/** The staging key the caller's upload of `documentId` writes, and the folder of every person's upload of that id. */
function stagedKeys(caller: ActionContext, documentId: string): { own: string; idFolder: string } {
  const own = uploadStagingPath(caller.orgId, documentUploadPath(caller, documentId, JOB_PHOTO_KEY_NAME));
  const personFolder = own.slice(0, own.lastIndexOf('/') + 1);
  return { own, idFolder: personFolder.slice(0, personFolder.length - caller.userId.length - 1) };
}

/** Whether another person staged an upload under the document id; null when storage could not tell (logged). */
async function stagedByAnotherPerson(caller: ActionContext, documentId: string): Promise<boolean | null> {
  const { own, idFolder } = stagedKeys(caller, documentId);
  const ownFolder = own.slice(0, own.lastIndexOf('/') + 1);
  try {
    const keys = await listStorageObjectPaths({ organizationId: caller.orgId, prefix: idFolder });
    return keys.some((key) => !key.startsWith(ownFolder));
  } catch (error) {
    logError('jobPhotoUpload: staged uploads listing failed', error);
    return null;
  }
}

const uploadedEventSchema = z.object({ jobId: z.string().nullable(), originalFileName: z.string() });

type Registration = { uploadedBy: string | null; jobId: string | null; originalFileName: string };

/**
 * What registered the document id: its uploader, job and file name, from the
 * upload's audit event, which the registration writes in its transaction and
 * no later change of the document rewrites. null when the id is unregistered,
 * undefined when the read failed (logged).
 */
async function readRegistration(
  caller: ActionContext,
  documentId: string,
): Promise<Registration | null | undefined> {
  const { data, error } = await loggedRead(
    'jobPhotoUpload: upload event read failed',
    createSupabaseAdminClient()
      .from('document_audit_events')
      .select('actor_id, event_payload')
      .eq('organization_id', caller.orgId)
      .eq('document_id', documentId)
      .eq('event_type', 'uploaded')
      .maybeSingle(),
  );
  if (error) return undefined;
  if (!data) return null;
  const payload = uploadedEventSchema.safeParse(data.event_payload);
  if (!payload.success) {
    logError('jobPhotoUpload: upload event unreadable', payload.error);
    return undefined;
  }
  return { uploadedBy: data.actor_id, ...payload.data };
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
 * ticket of an id reserves its key; a later one renews the URL for that key.
 * A registered id, or one another person staged, gets no ticket.
 */
export async function reserveJobPhotoUpload(
  caller: ActionContext,
  request: { documentId: string; jobId: string; contentType: string; sizeBytes: number },
): Promise<JobPhotoUploadTicketResult> {
  const registration = await readRegistration(caller, request.documentId);
  if (registration === undefined) return { success: false, error: 'load_failed' };
  if (registration)
    return {
      success: false,
      error: registration.uploadedBy === caller.userId ? 'already_registered' : 'not_authorized',
    };
  const foreign = await stagedByAnotherPerson(caller, request.documentId);
  if (foreign === null) return { success: false, error: 'load_failed' };
  if (foreign) return { success: false, error: 'not_authorized' };

  const expiresAt = new Date(Date.now() + JOB_PHOTO_UPLOAD_URL_SECONDS * 1000).toISOString();
  const ticket = await issueDocumentUploadTicket(caller, {
    documentId: request.documentId,
    target: jobTarget(request.jobId),
    keyFileName: JOB_PHOTO_KEY_NAME,
    mimeType: request.contentType,
    fileSizeBytes: request.sizeBytes,
    expiresInSeconds: JOB_PHOTO_UPLOAD_URL_SECONDS,
  });
  if (!ticket.success) return { success: false, error: TICKET_ERRORS[ticket.error] ?? 'ticket_failed' };

  // The placeholder marks the reservation. Written only where no object is, it never replaces bytes
  // the device already put there.
  try {
    await putStorageObject({
      organizationId: caller.orgId,
      path: uploadStagingPath(caller.orgId, ticket.ticket.storagePath),
      body: EMPTY_PLACEHOLDER,
      contentType: request.contentType,
      ifAbsent: true,
    });
  } catch (error) {
    logError('jobPhotoUpload: placeholder write failed', error);
    return { success: false, error: 'ticket_failed' };
  }
  return {
    success: true,
    ticket: { documentId: request.documentId, uploadUrl: ticket.ticket.uploadUrl, expiresAt },
  };
}

type JobPhotoUploadStateResult = ActionResult<{ state: UploadState }, 'not_authorized' | 'load_failed'>;

/** Where the caller's upload of the document id stands. Another person's id is `not_authorized`. */
export async function readJobPhotoUploadState(
  caller: ActionContext,
  documentId: string,
): Promise<JobPhotoUploadStateResult> {
  const registration = await readRegistration(caller, documentId);
  if (registration === undefined) return { success: false, error: 'load_failed' };
  if (registration)
    return registration.uploadedBy === caller.userId
      ? { success: true, state: 'registered' }
      : { success: false, error: 'not_authorized' };
  const foreign = await stagedByAnotherPerson(caller, documentId);
  if (foreign === null) return { success: false, error: 'load_failed' };
  if (foreign) return { success: false, error: 'not_authorized' };
  try {
    const head = await headStorageObject({
      organizationId: caller.orgId,
      path: stagedKeys(caller, documentId).own,
    });
    if (!head.exists) return { success: true, state: 'none' };
    return { success: true, state: head.sizeBytes ? 'uploaded' : 'reserved' };
  } catch (error) {
    logError('jobPhotoUpload: staged upload read failed', error);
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
  // Nothing was put to the key, or only the ticket's empty placeholder.
  file_missing: 'upload_missing',
  file_empty: 'upload_missing',
  file_too_large: 'invalid_file',
  load_failed: 'load_failed',
};

/**
 * Registers the caller's uploaded photo as a document of the job, once per
 * document id. A registered id of the caller with the same job and file name
 * answers `replayed`, also after the job or its assignment went; with another
 * job or file name it is an `idempotency_conflict`; another person's is `not_authorized`.
 */
export async function registerJobPhoto(
  caller: ActionContext,
  photo: { documentId: string; jobId: string; uploaderId: string; fileName: string },
): Promise<JobPhotoRegisterResult> {
  const result = await registerDocumentUpload(caller, {
    documentId: photo.documentId,
    target: jobTarget(photo.jobId),
    keyFileName: JOB_PHOTO_KEY_NAME,
    originalFileName: photo.fileName,
    category: 'photo',
    expectedUploaderId: photo.uploaderId,
  });
  if (result.success) return { success: true, replayed: false };
  if (result.error !== 'already_finalized')
    return { success: false, error: REGISTER_ERRORS[result.error] ?? 'register_failed' };

  const registration = await readRegistration(caller, photo.documentId);
  if (!registration) return { success: false, error: 'load_failed' };
  if (registration.uploadedBy !== caller.userId) return { success: false, error: 'not_authorized' };
  return registration.jobId === photo.jobId && registration.originalFileName === photo.fileName
    ? { success: true, replayed: true }
    : { success: false, error: 'idempotency_conflict' };
}
