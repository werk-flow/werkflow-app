import 'server-only';

import type { Tables } from '@werkflow/database-types';
import type { ActionResult } from '@/lib/action-result';
import { loggedRead } from '@/lib/data/read-request-cache';
import { DOCUMENT_MAX_FILE_SIZE_BYTES } from '@/lib/documents/types';
import { logError } from '@/lib/logging';
import {
  copyStagedUpload,
  discardStorageObjects,
  uploadStagingPath,
  type PromotedUpload,
} from '@/lib/storage/r2';
import type { AdminClient } from '@/lib/supabase/admin';
import { isConfirmedWriteRefusal } from '@/lib/supabase/write-refusal';

// The storage steps of a protected personnel upload. The actions in
// lifecycle-actions.ts authorize the caller and verify the cleanup token first.
// A finalize copies the staged upload to a key of its own, so no other
// finalize and no cleanup ever writes or removes the key a document registered.

/** `storagePath` is the ticket's path: its staging key holds the browser's upload. */
type PersonnelUpload = {
  admin: AdminClient;
  organizationId: string;
  documentId: string;
  storagePath: string;
};

/**
 * The registered document of the upload, or `undefined` when the read failed:
 * only a completed read proves that no document registered it.
 */
export async function readPersonnelUploadOwner(
  { admin, organizationId, documentId }: PersonnelUpload,
  label: string,
): Promise<
  | Pick<Tables<'documents'>, 'size_bytes' | 'mime_type' | 'storage_path' | 'current_version_number'>
  | null
  | undefined
> {
  const { data, error } = await loggedRead(
    label,
    admin
      .from('documents')
      .select('size_bytes, mime_type, storage_path, current_version_number')
      .eq('organization_id', organizationId)
      .eq('id', documentId)
      .maybeSingle(),
  );
  return error ? undefined : data;
}

type AcceptedPersonnelUpload = ActionResult<{
  storagePath: string;
  copied: boolean;
  sizeBytes: number;
  contentType: string | null;
}>;

/**
 * The upload as a registered document holds it, or null when none does. A
 * replay copies nothing: the database function answers it from its operation
 * record, so the ticket's path stands in for the key (`copied` is false).
 */
async function acceptRegisteredUpload(upload: PersonnelUpload): Promise<AcceptedPersonnelUpload | null> {
  const owner = await readPersonnelUploadOwner(upload, 'acceptPersonnelUpload: documents read failed');
  if (owner === undefined) return { success: false, error: 'load_failed' };
  if (owner === null) return null;
  return {
    success: true,
    storagePath: upload.storagePath,
    copied: false,
    sizeBytes: owner.size_bytes,
    contentType: owner.mime_type,
  };
}

/**
 * The object a finalize registers. A first finalize copies the staging key to
 * a key of its own and checks it; a file it refuses leaves neither. A failed
 * read or storage call keeps the staged upload for the retry.
 */
export async function acceptPersonnelUpload(upload: PersonnelUpload): Promise<AcceptedPersonnelUpload> {
  const registered = await acceptRegisteredUpload(upload);
  if (registered) return registered;
  const { organizationId } = upload;
  let head: PromotedUpload;
  try {
    head = await copyStagedUpload({ organizationId, path: upload.storagePath });
  } catch (error) {
    logError('acceptPersonnelUpload: storage failed', error);
    return { success: false, error: 'upload_failed' };
  }
  // Another finalize of this upload may have registered it and removed the
  // staged original since the first read.
  if (!head.exists)
    return (await acceptRegisteredUpload(upload)) ?? { success: false, error: 'file_missing' };
  const reject = async (error: 'file_missing' | 'file_too_large') => {
    await discardUploadAndCopy(upload, head.path);
    return { success: false, error } as const;
  };
  if (!head.sizeBytes || head.sizeBytes <= 0) return reject('file_missing');
  if (head.sizeBytes > DOCUMENT_MAX_FILE_SIZE_BYTES) return reject('file_too_large');
  return {
    success: true,
    storagePath: head.path,
    copied: true,
    sizeBytes: head.sizeBytes,
    contentType: head.contentType,
  };
}

async function discardUploadAndCopy(
  { organizationId, storagePath }: PersonnelUpload,
  copyPath: string,
): Promise<void> {
  await discardStorageObjects({
    organizationId,
    paths: [copyPath, uploadStagingPath(organizationId, storagePath)],
  });
}

/**
 * Removes the staged upload and the finalize's own copy after the database
 * refused the registration. After an unknown outcome both stay: the
 * registration may still commit, and if it did not, the retry copies the
 * staged upload again.
 */
export async function discardRefusedPersonnelUpload(
  upload: PersonnelUpload,
  accepted: { storagePath: string; copied: boolean },
  error: { code?: string } | null,
): Promise<void> {
  if (!isConfirmedWriteRefusal(error)) return;
  if (accepted.copied) await discardUploadAndCopy(upload, accepted.storagePath);
  else await discardStagedPersonnelUpload(upload);
}

/**
 * Removes the staged upload of a registered document, and the finalize's own
 * copy when the database answered it as a replay of another finalize, whose
 * copy the document holds. Only the first version is sure to hold the key it
 * was registered with; without that proof the copy stays.
 */
export async function discardRegisteredPersonnelUpload(
  upload: PersonnelUpload,
  accepted: { storagePath: string; copied: boolean },
): Promise<void> {
  if (accepted.copied) {
    const owner = await readPersonnelUploadOwner(
      upload,
      'discardRegisteredPersonnelUpload: documents read failed',
    );
    if (owner?.current_version_number === 1 && owner.storage_path !== accepted.storagePath) {
      return discardUploadAndCopy(upload, accepted.storagePath);
    }
  }
  await discardStagedPersonnelUpload(upload);
}

/** Removes the staging object of a registered or abandoned upload, never a copy a document registered. */
export async function discardStagedPersonnelUpload({
  organizationId,
  storagePath,
}: PersonnelUpload): Promise<void> {
  await discardStorageObjects({ organizationId, paths: [uploadStagingPath(organizationId, storagePath)] });
}
