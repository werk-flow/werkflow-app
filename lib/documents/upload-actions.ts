'use server';

import { randomUUID } from 'crypto';
import { loggedRead } from '@/lib/data/read-request-cache';
import { logError } from '@/lib/logging';
import { createSignedUploadUrl } from '@/lib/storage/r2';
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
  toDocumentCategory,
  type DocumentCategory,
  type DocumentResult,
  type DocumentRow,
  type DocumentUploadTicketResult,
  type DocumentVersion,
  type DocumentVersionUploadTicketResult,
  type VersionResult,
} from './types';
import {
  discardRefusedCopy,
  documentUploadPath,
  issueDocumentUploadTicket,
  registerDocumentUpload,
} from './upload-core';
import {
  documentWriteFailure,
  revalidateDocuments,
  acceptUploadedObject,
  discardStagedUpload,
} from './write-support';

// A sent category maps to its known value or 'other'; only a missing one falls back to inference.
function parseDocumentCategory(value: string | null): DocumentCategory | null {
  return value === null ? null : toDocumentCategory(value);
}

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
  const registered = await registerDocumentUpload(auth.context, {
    documentId: input.documentId,
    target: normalizeUploadTarget(input),
    uploadPath: documentUploadPath(auth.context, input.documentId, originalFileName),
    originalFileName,
    category: parseDocumentCategory(input.category ?? null),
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

export async function finalizeDocumentVersionUpload(
  rawInput: FinalizeDocumentVersionUploadInput,
): Promise<VersionResult> {
  const input = parseActionInput(finalizeDocumentVersionUploadInputSchema, rawInput);
  if (!input) return INVALID_INPUT;
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) return auth;

  // The ticket's key, recomputed from the session's organization and person:
  // a client never names a foreign key, nor another person's staged upload.
  // Finalize promotes its staging object.
  const originalFileName = input.fileName.trim() || 'Dokument';
  const ticketPath = documentVersionUploadPath(auth.context, {
    documentId: input.documentId,
    uploadId: input.uploadId,
    versionNumber: input.versionNumber,
    fileName: originalFileName,
  });

  const existing = await getManageableDocument(auth.context, input.documentId);
  if (!existing.success) return existing;

  const nextVersionNumber = existing.document.current_version_number + 1;
  const ticketIsStale = input.versionNumber !== nextVersionNumber;
  if (ticketIsStale) {
    // A version landed between ticket and finalize; the upload must not become
    // the current file. Its staging object goes, which no saved version shares.
    await discardStagedUpload(auth.context.orgId, ticketPath);
    // That version may be this upload's own, saved by a try whose answer got
    // lost, also when the document was filed or recategorized since.
    const ownVersion = await isOwnSavedVersion(auth.context, existing.document, input);
    if (ownVersion === undefined) return { success: false, error: 'load_failed' };
    if (ownVersion) return { success: false, error: 'already_finalized' };
  }

  const versionable = refuseNewVersion(existing.document);
  if (!versionable.success) {
    // A manager filed the document after this ticket, so no finalize of the
    // upload can succeed. Only its staging object goes, never a registered key.
    if (versionable.error === 'document_filed' && !ticketIsStale) {
      await discardStagedUpload(auth.context.orgId, ticketPath);
    }
    return versionable;
  }
  if (ticketIsStale) return { success: false, error: 'version_conflict' };

  const head = await acceptUploadedObject({
    organizationId: auth.context.orgId,
    storagePath: ticketPath,
    failureLabel: 'Failed to verify uploaded version object',
  });
  if (!head.success) return head;
  const { contentType, storagePath } = head;

  // One transaction archives the current file, makes the upload current and records it.
  const { data: updatedDocument, error } = await auth.context.admin.rpc('finalize_document_version_upload', {
    p_actor_id: auth.context.userId,
    p_organization_id: auth.context.orgId,
    p_document_id: existing.document.id,
    p_expected_version_number: existing.document.current_version_number,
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
    await discardRefusedCopy(auth.context.orgId, storagePath, error);
    return failure;
  }

  const version: DocumentVersion = {
    id: 'latest',
    organizationId: auth.context.orgId,
    documentId: existing.document.id,
    versionNumber: nextVersionNumber,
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
