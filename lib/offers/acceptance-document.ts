import 'server-only';

import type { ActionFailure } from '@/lib/action-result';
import { bindUploadPathToCreator, buildDocumentStoragePath } from '@/lib/documents/storage-path';
import { DOCUMENT_MAX_FILE_SIZE_BYTES } from '@/lib/documents/types';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { AcceptOfferInput } from './action-schemas';
import { logError } from '@/lib/logging';
import { copyStagedUpload, discardStorageObjects, uploadStagingPath } from '@/lib/storage/r2';

/** The signed copy or email the browser uploaded under a library ticket (`createDocumentUploadTicket`). */
type AcceptanceUpload = { documentId: string; fileName: string };

/** The server's own copy of the upload, as accept_offer_with_document_and_skonto_choice registers it. */
type AcceptanceDocument = {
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
async function copyAcceptanceUpload(
  context: { orgId: string; userId: string },
  upload: AcceptanceUpload,
  path: string,
): Promise<
  | { success: true; document: AcceptanceDocument; settle: (registered: boolean) => Promise<void> }
  | ActionFailure
> {
  const organizationId = context.orgId;
  const fileName = upload.fileName.trim();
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

/** A committed attempt needs no staging bytes; the RPC still authorizes and confirms its replay. */
export async function prepareAcceptanceDocument(
  context: Parameters<typeof copyAcceptanceUpload>[0],
  input: Pick<AcceptOfferInput, 'offerId' | 'attemptKey' | 'document'>,
): Promise<Awaited<ReturnType<typeof copyAcceptanceUpload>> | null> {
  if (!input.document) return null;
  const organizationId = context.orgId;
  const path = bindUploadPathToCreator(
    buildDocumentStoragePath({ organizationId, ...input.document }),
    context.userId,
  );
  if (await hasCommittedAcceptance(organizationId, input)) {
    // No new copy was made: discard only the caller's staging upload, never the registered document.
    await discardStorageObjects({ organizationId, paths: [uploadStagingPath(organizationId, path)] });
    return null;
  }
  const copied = await copyAcceptanceUpload(context, input.document, path);
  // The original request may commit and clean staging after the first read.
  if (
    !copied.success &&
    copied.error === 'file_missing' &&
    (await hasCommittedAcceptance(context.orgId, input))
  )
    return null;
  return copied;
}

async function hasCommittedAcceptance(
  organizationId: string,
  input: Pick<AcceptOfferInput, 'offerId' | 'attemptKey'>,
): Promise<boolean> {
  const { data, error } = await createSupabaseAdminClient()
    .from('offer_events')
    .select('id')
    .eq('organization_id', organizationId)
    .eq('offer_id', input.offerId)
    .eq('attempt_key', input.attemptKey)
    .eq('event_type', 'accepted')
    .maybeSingle();
  if (error) throw new Error('offer_acceptance_replay_read_failed');
  return data !== null;
}
