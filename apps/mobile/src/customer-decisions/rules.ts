import { customerDecisionPayloadSchema } from '@werkflow/contracts/customer-decision';
import { DOCUMENT_MAX_FILE_SIZE_BYTES } from '@werkflow/contracts/document-limits';
import { holdsStorableText } from '@werkflow/contracts/storable-text';
import { jobPhotoUploadTicketRequestSchema } from '@werkflow/contracts/uploads';
import { isUuid } from '@werkflow/contracts/uuid';
import type { WorkArtifactDraftInput } from '@werkflow/contracts/work-artifact-draft';
import type { z } from '@werkflow/contracts/zod';
import type { OperationAnswer } from '@/operations/operation-store';
import { imageTypeOf } from '@/photos/image-type';
import { reportDraft } from '@/reports/report-form';
import type { StoredReport } from '@/reports/report-store';
import { NO_ACCESS } from '@/store/refusals';

// Reject text the server cannot store while the recorder can still correct it.
export const storableDecision = customerDecisionPayloadSchema.refine(holdsStorableText);
type Payload = z.output<typeof storableDecision>;
export type CustomerAnswer = Pick<Payload, 'decision' | 'reason' | 'signer'>;
type Signature = NonNullable<Payload['signature']>;

// A fresh upload can fix a rejected transfer, but cannot restore a file, job, access or document id.
const permanentPhotoFailures = new Set(['file_missing', NO_ACCESS, 'not_found', 'idempotency_conflict']);

export function blocksReview({ reason }: StoredReport['photos'][number]) {
  return reason !== null && permanentPhotoFailures.has(reason);
}

/** Preview exactly the payload the report operation will use, including its default capture time. */
export function signableDraft(report: StoredReport, authorId: string, writing: boolean) {
  const { form, photos } = report;
  if (
    writing ||
    report.state !== 'draft' ||
    form?.visibility !== 'customer_facing' ||
    form.picking ||
    photos.some(blocksReview)
  )
    return null;
  return reportDraft(
    { ...report, form },
    authorId,
    photos.map(({ documentId, linkId }) => ({ documentId, linkId })),
  );
}

// The native encoder owns the pixels. Reject a truncated stream or text and EXIF metadata.
function completeDrawing(png: Uint8Array): boolean {
  if (png.byteLength > DOCUMENT_MAX_FILE_SIZE_BYTES || imageTypeOf(png) !== 'image/png') return false;
  const bytes = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let pixels = false;
  // Eight signature bytes, then chunks of length, type, data and checksum.
  for (let offset = 8; offset + 12 <= bytes.byteLength; ) {
    const length = bytes.getUint32(offset);
    const type = String.fromCharCode(...png.subarray(offset + 4, offset + 8));
    if (offset === 8 && (type !== 'IHDR' || length !== 13)) return false;
    if (['tEXt', 'iTXt', 'zTXt', 'eXIf'].includes(type)) return false;
    if (type === 'IDAT' && length > 0) pixels = true;
    offset += length + 12;
    if (type === 'IEND') return pixels && length === 0 && offset === bytes.byteLength;
  }
  return false;
}

/** The drawing area supplies a finished PNG, never its strokes. An unsigned answer has neither id. */
export function decisionPayload(
  draft: WorkArtifactDraftInput,
  { decision, reason, signer }: CustomerAnswer,
  ids: { operationId: string; draftOperationId: string },
  ink: { png: Uint8Array; signature: Signature } | null,
): Payload | null {
  const { artifactId, revisionId, authorId: recorderId, jobId } = draft;
  const keys = [ids.operationId, ids.draftOperationId];
  if (ink) {
    const { png, signature } = ink;
    if (!completeDrawing(png)) return null;
    const ticket = jobPhotoUploadTicketRequestSchema.safeParse({
      documentId: signature.documentId,
      jobId,
      contentType: 'image/png',
      sizeBytes: png.byteLength,
      signature: { artifactId, revisionId },
    });
    if (
      !ticket.success ||
      draft.photos.some((photo) => photo.documentId.toLowerCase() === ticket.data.documentId)
    )
      return null;
    keys.push(signature.actionId, signature.documentId);
  }
  if (!keys.every(isUuid) || new Set(keys.map((id) => id.toLowerCase())).size !== keys.length) return null;
  return (
    storableDecision.safeParse({
      artifactId,
      revisionId,
      recorderId,
      decision,
      signer,
      ...(reason !== undefined && { reason }),
      ...(ink && { signature: ink.signature }),
    }).data ?? null
  );
}

// version_conflict, office_changed and idempotency_conflict can mean the server holds
// this revision or a newer one. Keep those and unknown answers sealed for reconciliation.
export function draftProgress({ means, outcome, code, reference }: OperationAnswer) {
  if (means === 'done') return 'draft_accepted';
  if (outcome === 'rejected' && (code === 'invalid' || (code === 'not_found' && reference)))
    return 'draft_rejected';
  return 'draft_conflict';
}

export function decisionEdit(progress: string, lostAccess: boolean) {
  if (lostAccess) return 'forbidden';
  return progress === 'local' || progress === 'draft_rejected' ? 'discard_and_renew' : 'reconcile';
}
