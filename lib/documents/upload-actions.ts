'use server';

import { randomUUID } from 'crypto';
import type { ActionFailure, ActionResult } from '@/lib/action-result';
import { loggedRead } from '@/lib/data/read-request-cache';
import { logError } from '@/lib/logging';
import { resolveActionContextFor } from '@/lib/org/action-context';
import { createSignedUploadUrl, discardStorageObjects } from '@/lib/storage/r2';
import { isConfirmedWriteRefusal } from '@/lib/supabase/write-refusal';
import {
  getAuthorizedDocumentContext,
  getManageableDocument,
  getVersionableDocument,
  normalizeUploadTarget,
  refuseNewVersion,
  type AuthorizedDocumentContext,
} from './access';
import {
  createDocumentUploadTicketInputSchema,
  createDocumentVersionUploadTicketInputSchema,
  finalizeDocumentUploadInputSchema,
  finalizeDocumentVersionUploadInputSchema,
  INVALID_INPUT,
  parseActionInput,
  type CreateDocumentUploadTicketInput,
  type CreateDocumentVersionUploadTicketInput,
  type FinalizeDocumentUploadInput,
  type FinalizeDocumentVersionUploadInput,
} from './action-schemas';
import { hydrateWrittenDocument } from './hydration';
import {
  bindUploadPathToCreator,
  buildDocumentVersionStoragePath,
  buildDocumentVersionUploadFolder,
} from './storage-path';
import {
  DOCUMENT_MAX_FILE_SIZE_BYTES,
  DOCUMENT_STORAGE_BUCKET,
  type DocumentResult,
  type DocumentRow,
  type DocumentUploadTicketResult,
  type DocumentVersion,
  type DocumentVersionUploadTicketResult,
  type VersionResult,
} from './types';
import { documentUploadPath, issueDocumentUploadTicket, registerDocumentUpload } from './upload-core';
import {
  documentWriteFailure,
  revalidateDocuments,
  acceptUploadedObject,
  discardStagedUpload,
  isRefusedFile,
} from './write-support';

/** The key of a version upload ticket, bound like a document's (`documentUploadPath`), inside the upload's own folder. */
function documentVersionUploadPath(
  context: AuthorizedDocumentContext,
  upload: { documentId: string; uploadId: string; versionNumber: number; fileName: string },
): string {
  return bindUploadPathToCreator(
    buildDocumentVersionStoragePath({ organizationId: context.orgId, ...upload }),
    context.userId,
  );
}

export async function createDocumentUploadTicket(
  rawInput: CreateDocumentUploadTicketInput,
): Promise<DocumentUploadTicketResult> {
  const input = parseActionInput(createDocumentUploadTicketInputSchema, rawInput);
  if (!input) return INVALID_INPUT;
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) return auth;
  // Another tab can switch organizations between files. The expected organization can only veto a ticket.
  if (input.expectedOrganizationId !== undefined && input.expectedOrganizationId !== auth.context.orgId)
    return { success: false, error: 'organization_changed' };

  const documentId = randomUUID();
  return issueDocumentUploadTicket(auth.context, {
    documentId,
    target: normalizeUploadTarget(input),
    uploadPath: documentUploadPath(auth.context, documentId, input.fileName.trim() || 'Dokument'),
    mimeType: input.mimeType || 'application/octet-stream',
    fileSizeBytes: input.fileSizeBytes,
  });
}

export async function finalizeDocumentUpload(rawInput: FinalizeDocumentUploadInput): Promise<DocumentResult> {
  const input = parseActionInput(finalizeDocumentUploadInputSchema, rawInput);
  if (!input) return INVALID_INPUT;
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) return auth;

  const originalFileName = input.fileName.trim() || 'Dokument';
  if (input.expectedOrganizationId !== undefined && input.expectedOrganizationId !== auth.context.orgId) {
    // Recheck membership before touching staging in the original organization. Only the
    // creator's key can be discarded, never the copy a previous attempt may have registered.
    const original = await resolveActionContextFor(input.expectedOrganizationId);
    if (original.success && original.context.userId === auth.context.userId) {
      await discardStagedUpload(
        original.context.orgId,
        documentUploadPath(original.context, input.documentId, originalFileName),
      );
    }
    return { success: false, error: 'organization_changed' };
  }

  const registered = await registerDocumentUpload(auth.context, {
    documentId: input.documentId,
    target: normalizeUploadTarget(input),
    uploadPath: documentUploadPath(auth.context, input.documentId, originalFileName),
    originalFileName,
    category: input.category ?? null,
    expectedUploaderId: input.expectedUploaderId,
  });
  if (!registered.success) return registered;
  return hydrateWrittenDocument(auth.context, registered.documentRow);
}

export async function createDocumentVersionUploadTicket(
  rawInput: CreateDocumentVersionUploadTicketInput,
): Promise<DocumentVersionUploadTicketResult> {
  const input = parseActionInput(createDocumentVersionUploadTicketInputSchema, rawInput);
  if (!input) return INVALID_INPUT;
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) return auth;

  const existing = await getVersionableDocument(auth.context, input.documentId);
  if (!existing.success) return existing;

  if (input.fileSizeBytes <= 0) {
    return { success: false, error: 'file_empty' };
  }

  if (input.fileSizeBytes > DOCUMENT_MAX_FILE_SIZE_BYTES) {
    return { success: false, error: 'file_too_large' };
  }

  const nextVersionNumber = existing.document.current_version_number + 1;
  const uploadId = randomUUID();
  const storagePath = documentVersionUploadPath(auth.context, {
    documentId: existing.document.id,
    uploadId,
    versionNumber: nextVersionNumber,
    fileName: input.fileName.trim() || 'Dokument',
  });

  try {
    const uploadUrl = await createSignedUploadUrl({
      path: storagePath,
      organizationId: auth.context.orgId,
      contentType: input.mimeType || 'application/octet-stream',
    });

    return {
      success: true,
      ticket: {
        documentId: existing.document.id,
        versionNumber: nextVersionNumber,
        uploadId,
        storagePath,
        uploadUrl,
      },
    };
  } catch (error) {
    logError('Failed to create version upload ticket', error);
    return { success: false, error: 'ticket_failed' };
  }
}

/**
 * Whether this upload saved version `versionNumber` of the document: the
 * caller saved it from the upload's own folder, so another upload's version
 * never counts, even under the same number and file name. `undefined` when
 * the archived version could not be read (logged).
 */
async function isOwnSavedVersion(
  context: AuthorizedDocumentContext,
  document: DocumentRow,
  upload: { versionNumber: number; uploadId: string },
): Promise<boolean | undefined> {
  let saved: { storage_path: string; uploaded_by: string } | null = null;
  if (upload.versionNumber === document.current_version_number) {
    saved = document;
  } else if (upload.versionNumber < document.current_version_number) {
    const { data, error } = await loggedRead(
      'isOwnSavedVersion: document_versions read failed',
      context.admin
        .from('document_versions')
        .select('storage_path, uploaded_by')
        .eq('organization_id', context.orgId)
        .eq('document_id', document.id)
        .eq('version_number', upload.versionNumber)
        .maybeSingle(),
    );
    if (error) return undefined;
    saved = data;
  }
  const uploadFolder = buildDocumentVersionUploadFolder({
    organizationId: context.orgId,
    documentId: document.id,
    uploadId: upload.uploadId,
  });
  return saved?.uploaded_by === context.userId && saved.storage_path.startsWith(`${uploadFolder}/`);
}

/**
 * The document this upload may still become the next version of, or why not.
 * Every refusal settles the upload; a failed read keeps it for the retry.
 */
async function readVersionUploadTarget(
  context: AuthorizedDocumentContext,
  upload: { documentId: string; versionNumber: number; uploadId: string },
  settleStaging: () => Promise<void>,
): Promise<ActionResult<{ document: DocumentRow }>> {
  const existing = await getManageableDocument(context, upload.documentId);
  if (!existing.success) {
    if (existing.error !== 'load_failed') await settleStaging();
    return existing;
  }

  const ticketIsStale = upload.versionNumber !== existing.document.current_version_number + 1;
  // A version landed between ticket and finalize, or a manager filed or recategorized the document.
  const versionable = refuseNewVersion(existing.document);
  if (ticketIsStale || !versionable.success) await settleStaging();
  if (ticketIsStale) {
    // The version that landed may be this upload's own, saved by a try whose answer got
    // lost, also when the document was filed or recategorized since.
    const ownVersion = await isOwnSavedVersion(context, existing.document, upload);
    if (ownVersion === undefined) return { success: false, error: 'load_failed' };
    if (ownVersion) return { success: false, error: 'already_finalized' };
  }
  if (!versionable.success) return versionable;
  return ticketIsStale ? { success: false, error: 'version_conflict' } : existing;
}

/**
 * The answer of a finalize that found its staged upload gone or was refused by
 * the database: another try of the same upload may have saved it since this one
 * read the document, and then it is saved, whatever this one ran into.
 */
async function answerUnlessSaved(
  context: AuthorizedDocumentContext,
  upload: { documentId: string; versionNumber: number; uploadId: string },
  failure: ActionFailure,
): Promise<ActionFailure> {
  const current = await getManageableDocument(context, upload.documentId);
  if (!current.success) return current;
  const saved = await isOwnSavedVersion(context, current.document, upload);
  if (saved === undefined) return { success: false, error: 'load_failed' };
  if (saved) return { success: false, error: 'already_finalized' };
  // Another upload took the number. A missing upload is sent again as the next version, which would
  // replace that one unseen, so the answer is the conflict.
  const isNumberTaken = current.document.current_version_number >= upload.versionNumber;
  return failure.error === 'file_missing' && isNumberTaken
    ? { success: false, error: 'version_conflict' }
    : failure;
}

export async function finalizeDocumentVersionUpload(
  rawInput: FinalizeDocumentVersionUploadInput,
): Promise<VersionResult> {
  const input = parseActionInput(finalizeDocumentVersionUploadInputSchema, rawInput);
  if (!input) return INVALID_INPUT;
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) return auth;

  // The ticket's key, recomputed from the session's organization and person:
  // a client never names a foreign key, nor another person's staged upload.
  const originalFileName = input.fileName.trim() || 'Dokument';
  const ticketPath = documentVersionUploadPath(auth.context, {
    documentId: input.documentId,
    uploadId: input.uploadId,
    versionNumber: input.versionNumber,
    fileName: originalFileName,
  });

  // No saved version shares the staging object. Only a failed read, a storage failure or an
  // unknown outcome keeps it, for the retry.
  const settleStaging = () => discardStagedUpload(auth.context.orgId, ticketPath);

  const target = await readVersionUploadTarget(auth.context, input, settleStaging);
  if (!target.success) return target;
  const { document } = target;

  const head = await acceptUploadedObject({
    organizationId: auth.context.orgId,
    storagePath: ticketPath,
    failureLabel: 'Failed to verify uploaded version object',
  });
  if (!head.success) {
    if (isRefusedFile(head.error)) await settleStaging();
    return head.error === 'file_missing' ? answerUnlessSaved(auth.context, input, head) : head;
  }
  const { contentType, storagePath } = head;

  // One transaction archives the current file, makes the upload current and records it.
  const { data: updatedDocument, error } = await auth.context.admin.rpc('finalize_document_version_upload', {
    p_actor_id: auth.context.userId,
    p_organization_id: auth.context.orgId,
    p_document_id: document.id,
    p_expected_version_number: document.current_version_number,
    p_storage_path: storagePath,
    p_original_file_name: originalFileName,
    p_mime_type: contentType,
    p_size_bytes: head.sizeBytes,
  });
  if (error || !updatedDocument) {
    const failure = documentWriteFailure(
      'Failed to store the new document version',
      error,
      ['version_conflict', 'document_not_found', 'versioning_not_supported', 'document_filed'],
      'version_failed',
    );
    // Only this finalize wrote its copy; a concurrent one that committed made its own current.
    if (isConfirmedWriteRefusal(error)) {
      await discardStorageObjects({ organizationId: auth.context.orgId, paths: [storagePath] });
      await settleStaging();
      return answerUnlessSaved(auth.context, input, failure);
    }
    return failure;
  }
  await settleStaging();

  const version: DocumentVersion = {
    id: 'latest',
    organizationId: auth.context.orgId,
    documentId: document.id,
    versionNumber: input.versionNumber,
    storageBucket: DOCUMENT_STORAGE_BUCKET,
    storagePath,
    originalFileName,
    mimeType: contentType,
    sizeBytes: head.sizeBytes,
    uploadedBy: auth.context.userId,
    createdAt: updatedDocument.updated_at,
    uploader: null,
  };

  revalidateDocuments();
  return { success: true, version };
}
