import 'server-only';

import type { ActionFailure } from '@/lib/action-result';
import { bindUploadPathToCreator, buildDocumentStoragePath } from '@/lib/documents/storage-path';
import { DOCUMENT_MAX_FILE_SIZE_BYTES } from '@/lib/documents/types';
import { logError } from '@/lib/logging';
import { copyStagedUpload, discardStorageObjects, uploadStagingPath } from '@/lib/storage/r2';

/** The signed copy or email the browser uploaded under a library ticket (`createDocumentUploadTicket`). */
export type AcceptanceUpload = { documentId: string; fileName: string };

/** The server's own copy of the upload, as accept_offer_with_document registers it. */
export type AcceptanceDocument = {
  documentId: string;
  storagePath: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
};

/**
 * Copies the upload to a key of its own and checks its size. The key is
 * recomputed from the session's organization and person, as the library's
 * finalize does, so no caller names another organization's object or another
 * person's upload. The staging object stays until `settle`, so a retry after
 * an unknown outcome copies it again under the same upload.
 */
export async function copyAcceptanceUpload(
  context: { orgId: string; userId: string },
  upload: AcceptanceUpload,
): Promise<
  | { success: true; document: AcceptanceDocument; settle: (registered: boolean) => Promise<void> }
  | ActionFailure
> {
  const organizationId = context.orgId;
  const fileName = upload.fileName.trim();
  const path = bindUploadPathToCreator(
    buildDocumentStoragePath({ organizationId, documentId: upload.documentId, fileName }),
    context.userId,
  );
  let copy;
  try {
    copy = await copyStagedUpload({ organizationId, path });
  } catch (error) {
    logError('copyAcceptanceUpload: copy failed', error);
    return { success: false, error: 'upload_failed' };
  }
  if (!copy.exists) return { success: false, error: 'file_missing' };
  const stagingPath = uploadStagingPath(organizationId, path);
  const sizeBytes = copy.sizeBytes ?? 0;
  if (sizeBytes <= 0 || sizeBytes > DOCUMENT_MAX_FILE_SIZE_BYTES) {
    await discardStorageObjects({ organizationId, paths: [copy.path, stagingPath] });
    return { success: false, error: sizeBytes <= 0 ? 'file_empty' : 'file_too_large' };
  }
  return {
    success: true,
    document: {
      documentId: upload.documentId,
      storagePath: copy.path,
      fileName,
      mimeType: copy.contentType || 'application/octet-stream',
      sizeBytes,
    },
    // Registered: only the copy stays. Refused, or a replay that registered nothing: neither stays.
    settle: (registered) =>
      discardStorageObjects({ organizationId, paths: registered ? [stagingPath] : [copy.path, stagingPath] }),
  };
}
