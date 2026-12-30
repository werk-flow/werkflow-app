import 'server-only';

import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import { createSignedUploadUrl, discardStorageObjects, signReservedUploadUrl } from '@/lib/storage/r2';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { isConfirmedWriteRefusal } from '@/lib/supabase/write-refusal';
import type { ActionResult } from '@/lib/action-result';
import {
  authorizeDocumentUploadTarget,
  type AuthorizedDocumentContext,
  type NormalizedUploadTarget,
} from './access';
import { inferDocumentCategory } from './category-inference';
import { readDocumentStoragePath } from './reads';
import { bindUploadPathToCreator, buildDocumentStoragePath } from './storage-path';
import {
  DOCUMENT_MAX_FILE_SIZE_BYTES,
  type DocumentCategory,
  type DocumentRow,
  type DocumentUploadTicketResult,
} from './types';
import {
  acceptUploadedObject,
  discardStagedUpload,
  documentWriteFailure,
  isRefusedFile,
  revalidateDocuments,
} from './write-support';

// The ticket and the registration of a new document upload, for a caller whose
// organization and role are established: the web's upload actions and the
// phone's photo upload (`job-photo-upload.ts`) both go through here, so one
// owner holds the rules of the upload flow
// (docs/technical/document-storage-and-access.md, "Upload flow").

function documentContextOf(caller: ActionContext): AuthorizedDocumentContext {
  return { ...caller, admin: createSupabaseAdminClient() };
}

/**
 * The key of a document upload, bound to the caller's organization and
 * person. Ticket and registration both build it from the caller, never from
 * input, so a client can never register a foreign object key, nor the staged
 * upload of another person's ticket.
 */
export function documentUploadPath(
  caller: Pick<ActionContext, 'orgId' | 'userId'>,
  documentId: string,
  keyFileName: string,
): string {
  return bindUploadPathToCreator(
    buildDocumentStoragePath({ organizationId: caller.orgId, documentId, fileName: keyFileName }),
    caller.userId,
  );
}

const UPLOAD_LINK_KINDS = [
  ['job', 'jobId'],
  ['project', 'projectId'],
  ['client', 'clientId'],
  ['employee', 'employeeId'],
  ['request', 'requestId'],
  ['equipment', 'equipmentId'],
  ['service_case', 'serviceCaseId'],
  ['maintenance_coverage', 'maintenanceCoverageId'],
] as const;

/** The one record an upload links to, or null for a library upload. */
function uploadLinkTarget(target: NormalizedUploadTarget): { kind: string; id: string } | null {
  for (const [kind, key] of UPLOAD_LINK_KINDS) {
    const id = target[key];
    if (id) return { kind, id };
  }
  return null;
}

export type UploadPurpose = 'document' | 'revision-signature';

type DocumentUploadTicketRequest = {
  documentId: string;
  target: NormalizedUploadTarget;
  /** The upload key, built on the server from the caller (`documentUploadPath`). */
  uploadPath: string;
  mimeType: string;
  fileSizeBytes: number;
  /** Signs the declared size, so storage refuses a body of any other length. */
  pinLength?: boolean;
  expiresInSeconds?: number;
};

/** Shared by ordinary document tickets and the web signature reservation. */
export async function authorizeDocumentTicket(
  caller: ActionContext,
  request: Pick<DocumentUploadTicketRequest, 'target' | 'fileSizeBytes'>,
): Promise<ActionResult> {
  if (request.fileSizeBytes <= 0) return { success: false, error: 'file_empty' };
  if (request.fileSizeBytes > DOCUMENT_MAX_FILE_SIZE_BYTES)
    return { success: false, error: 'file_too_large' };

  return authorizeDocumentUploadTarget(documentContextOf(caller), request.target);
}

/** Authorizes the target and signs a PUT for the staging key of the document's upload key. */
export async function issueDocumentUploadTicket(
  caller: ActionContext,
  request: DocumentUploadTicketRequest,
  purpose: UploadPurpose = 'document',
): Promise<DocumentUploadTicketResult> {
  const access = await authorizeDocumentTicket(caller, request);
  if (!access.success) return access;

  const storagePath = request.uploadPath;
  try {
    const upload = {
      path: storagePath,
      organizationId: caller.orgId,
      contentType: request.mimeType,
      ...(request.pinLength ? { contentLength: request.fileSizeBytes } : {}),
      ...(request.expiresInSeconds === undefined ? {} : { expiresInSeconds: request.expiresInSeconds }),
    };
    // A signature gets its deadline only when the office still has the revision the phone saw.
    const uploadUrl =
      purpose === 'revision-signature'
        ? await signReservedUploadUrl(upload)
        : await createSignedUploadUrl(upload);
    return { success: true, ticket: { documentId: request.documentId, storagePath, uploadUrl } };
  } catch (error) {
    logError('Failed to create document upload ticket', error);
    return { success: false, error: 'ticket_failed' };
  }
}

type DocumentUploadRegistration = {
  documentId: string;
  target: NormalizedUploadTarget;
  /** The key the ticket signed, built again from the caller. */
  uploadPath: string;
  originalFileName: string;
  /** null infers the category from the file. */
  category: DocumentCategory | null;
  /** The person the upload is for: only refuses, never authorizes. */
  expectedUploaderId?: string | undefined;
  /**
   * The caller removes the staging object once the registration settled,
   * because its device may resend after some refusals too. A refusal of the
   * target still removes it here.
   */
  callerSettlesStaging?: true;
};

/** One database function call writes the document, its link and their audit events. */
function writeDocumentRegistration(
  context: AuthorizedDocumentContext,
  { documentId, target, originalFileName, category }: DocumentUploadRegistration,
  copy: { storagePath: string; contentType: string; sizeBytes: number },
) {
  const linkTarget = uploadLinkTarget(target);
  return context.admin.rpc(
    'finalize_document_upload',
    rpcArgs('finalize_document_upload', {
      p_actor_id: context.userId,
      p_organization_id: context.orgId,
      p_document_id: documentId,
      p_folder_id: target.folderId,
      p_storage_path: copy.storagePath,
      p_original_file_name: originalFileName,
      // The function numbers a name another document of the folder has.
      p_display_name: originalFileName,
      p_category:
        category ?? inferDocumentCategory({ fileName: originalFileName, mimeType: copy.contentType }),
      p_mime_type: copy.contentType,
      p_size_bytes: copy.sizeBytes,
      p_link_kind: linkTarget?.kind ?? null,
      p_link_target_id: linkTarget?.id ?? null,
    }),
  );
}

/**
 * Registers an uploaded document once: authorizes the target again, copies the
 * staged object to a key of its own, checks the copy and registers it. The
 * staging object goes once the registration committed or was refused, and
 * stays after an unknown outcome for the retry. Answers the written row.
 */
export async function registerDocumentUpload(
  caller: ActionContext,
  registration: DocumentUploadRegistration,
): Promise<ActionResult<{ documentRow: DocumentRow }>> {
  // Identity stays with the session: the expected uploader only refuses, early and readably. A
  // phone that started the upload for one person must not register it under another person who
  // signed in meanwhile. The staging object stays where the device put it, for the author's next
  // try under the author's own session. Without the id the recomputed key binds the same way.
  if (registration.expectedUploaderId !== undefined && registration.expectedUploaderId !== caller.userId) {
    return { success: false, error: 'uploader_changed' };
  }

  const context = documentContextOf(caller);
  const { documentId, target, uploadPath } = registration;
  const settleStaging = async () => {
    if (!registration.callerSettlesStaging) await discardStagedUpload(caller.orgId, uploadPath);
  };

  // Only a completed read proves the upload unregistered. A registration that
  // read before a concurrent one committed still copies only to a key of its own.
  const registeredPath = await readDocumentStoragePath(context, documentId);
  if (registeredPath === undefined) return { success: false, error: 'load_failed' };
  if (registeredPath) {
    // An earlier try committed and its answer got lost, which kept the staging object.
    await settleStaging();
    return { success: false, error: 'already_finalized' };
  }

  const access = await authorizeDocumentUploadTarget(context, target);
  if (!access.success) {
    // A refusal ends the upload; a read that failed says nothing about it, and the bytes wait.
    if (access.error !== 'load_failed') await discardStagedUpload(caller.orgId, uploadPath);
    return access;
  }

  const head = await acceptUploadedObject({
    organizationId: caller.orgId,
    storagePath: uploadPath,
    failureLabel: 'Failed to verify uploaded document object',
  });
  if (!head.success) {
    if (isRefusedFile(head.error)) await settleStaging();
    if (head.error !== 'file_missing') return head;
    // A concurrent try may have committed and removed the staging object since the check above.
    const registeredSince = await readDocumentStoragePath(context, documentId);
    if (registeredSince === undefined) return { success: false, error: 'load_failed' };
    return registeredSince ? { success: false, error: 'already_finalized' } : head;
  }

  const { data: documentRow, error } = await writeDocumentRegistration(context, registration, head);
  if (error || !documentRow) {
    const failure = documentWriteFailure(
      'Failed to finalize document upload',
      error,
      [
        'already_finalized',
        'link_failed',
        'folder_not_found',
        'invalid_target',
        'not_a_member',
        'not_authorized',
      ],
      'create_failed',
    );
    // Only this registration wrote its copy; a concurrent one that committed registered its own.
    if (isConfirmedWriteRefusal(error)) {
      await discardStorageObjects({ organizationId: caller.orgId, paths: [head.storagePath] });
      await settleStaging();
    }
    return failure;
  }

  await settleStaging();
  revalidateDocuments();
  return { success: true, documentRow };
}
