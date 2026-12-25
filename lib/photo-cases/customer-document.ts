import { isJsonRecord } from '@/lib/supabase/json';

/**
 * Whether a document began as a photo a customer sent through a photo link, without an account. Its row names the
 * member who gave the link, because a document always names one; only the database writes the mark. A copy carries
 * the mark too and is the work of the member who made it.
 */
const beganWithCustomer = ({
  metadata,
  copiedFromDocumentId,
}: {
  metadata: unknown;
  copiedFromDocumentId: unknown;
}): boolean =>
  isJsonRecord(metadata) && typeof metadata.photoCaseId === 'string' && copiedFromDocumentId === null;

const FROM_CUSTOMER = 'Vom Kunden';

/** How a list names who uploaded a photo a customer sent. Null for a later version, which a member uploaded. */
export const customerUploaderLabel = (document: {
  metadata: unknown;
  copiedFromDocumentId: unknown;
  currentVersionNumber: number;
}): string | null =>
  document.currentVersionNumber === 1 && beganWithCustomer(document) ? FROM_CUSTOMER : null;

/** How the history names who sent the photo, also once the document has later versions. */
export const customerActorLabel = (eventPayload: unknown): string | null =>
  isJsonRecord(eventPayload) && eventPayload.source === 'photo_case' ? FROM_CUSTOMER : null;

/** Leaves „Hochgeladen von“ of the organization export empty where a customer sent the file. */
export function clearFalseUploaders(
  documents: readonly Record<string, unknown>[],
  versions: readonly Record<string, unknown>[],
): void {
  const photos = documents.filter((row) =>
    beganWithCustomer({ metadata: row.metadata, copiedFromDocumentId: row.copied_from_document_id }),
  );
  const ids = new Set(photos.map((row) => row.id));
  for (const row of photos) if (row.current_version_number === 1) row.uploaded_by = null;
  for (const row of versions)
    if (row.version_number === 1 && ids.has(row.document_id)) row.uploaded_by = null;
}
