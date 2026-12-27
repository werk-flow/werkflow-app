import 'server-only';

import {
  createSignedUploadUrl,
  discardStorageObjects,
  putStorageObject,
  readStorageObject,
  uploadStagingPath,
} from '@/lib/storage/r2';
import { uuidSchema } from '@/lib/validation/uuid';
import { cleanJpeg } from './clean-jpeg';
import { photoLinkSchema, type CustomerLink } from './customer-route';

// A customer's photo on its way into the storage. The phone puts it under a staging key; only what the server
// checked and cleaned stands under the photo's own key.

/**
 * A request about one photo. The page made its id up; it means a photo only inside the link's own case. An id stands
 * for one picture and is never used again: the first bytes stored under it stay.
 */
export const photoSchema = photoLinkSchema.extend({ id: uuidSchema.transform((id) => id.toLowerCase()) });

/** The keys of a photo, built from the link's row alone, so another case's id names nothing here. */
export function photoKeys(
  { organizationId, caseId }: CustomerLink,
  id: string,
): { path: string; upload: string } {
  const path = `${organizationId}/fotos/${caseId}/${id}.jpg`;
  return { path, upload: uploadStagingPath(organizationId, path) };
}

/** Lets the phone put one JPEG of exactly this size under the staging key. */
export const signPhotoUpload = (link: CustomerLink, id: string, sizeBytes: number): Promise<string> =>
  createSignedUploadUrl({
    organizationId: link.organizationId,
    path: photoKeys(link, id).path,
    contentType: 'image/jpeg',
    contentLength: sizeBytes,
  });

/** The bytes the phone uploaded, or null when none are there. */
async function readUpload(organizationId: string, path: string): Promise<Uint8Array | null> {
  try {
    return await readStorageObject({ organizationId, path });
  } catch (error) {
    if (error instanceof Error && error.message === 'storage_object_missing') return null;
    throw error;
  }
}

export const discardPhotoUpload = (link: CustomerLink, id: string): Promise<void> =>
  discardStorageObjects({ organizationId: link.organizationId, paths: [photoKeys(link, id).upload] });

/**
 * Checks an uploaded photo and stores what is left of it without metadata. The first copy under the photo's key
 * stays, so two finishes of one upload register the same bytes. A file that is no whole photo is removed.
 */
export async function keepCleanPhoto(
  link: CustomerLink,
  id: string,
): Promise<{ path: string; sizeBytes: number } | 'photo_missing' | 'photo_refused'> {
  const { organizationId } = link;
  const { path, upload } = photoKeys(link, id);
  const bytes = await readUpload(organizationId, upload);
  if (!bytes) return 'photo_missing';
  const photo = cleanJpeg(bytes);
  if (!photo) {
    await discardPhotoUpload(link, id);
    return 'photo_refused';
  }
  const copy = await putStorageObject({
    organizationId,
    path,
    body: photo,
    contentType: 'image/jpeg',
    ifAbsent: true,
  });
  return { path, sizeBytes: copy.created ? photo.length : (copy.sizeBytes ?? photo.length) };
}
