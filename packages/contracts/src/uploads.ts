import { isStorableText } from './storable-text';
import { uuidSchema } from './uuid';
import { z } from './zod';

// A job photo's way from the phone to the server (decision record 0010, the
// photo upload amendment): the device creates the document id once, asks for a
// ticket, puts the bytes to the signed URL, then registers the document with a
// `document.register` operation. Every step names the document id, never a
// storage key: the server derives the one key of that id itself.
// `POST /api/field-sync/v1/uploads` answers a ticket; `GET .../uploads/{documentId}` the upload state.

/** The photo types a phone uploads. */
const JOB_PHOTO_CONTENT_TYPES = [
  'image/jpeg',
  'image/png',
  'image/heic',
  'image/heif',
  'image/webp',
] as const;

/** One id, one key: an id is compared in its canonical lowercase form, as Postgres stores it. */
const idSchema = uuidSchema.transform((value) => value.toLowerCase());

export const jobPhotoUploadTicketRequestSchema = z.strictObject({
  documentId: idSchema,
  jobId: idSchema,
  contentType: z.enum(JOB_PHOTO_CONTENT_TYPES),
  sizeBytes: z.number().int().positive(),
  /**
   * A customer's signature on the job's Arbeitsnachweis: the server reserves
   * the id for this exact revision, and only a `work_artifact.customer_decision`
   * on that revision uses it. The photo registers with `document.register` as any other.
   */
  signature: z.strictObject({ artifactId: idSchema, revisionId: idSchema }).optional(),
});

/** A signed PUT for the photo's key. The PUT sends `contentType` as its `Content-Type`. */
export const jobPhotoUploadTicketSchema = z.object({
  documentId: z.string(),
  uploadUrl: z.string(),
  contentType: z.enum(JOB_PHOTO_CONTENT_TYPES),
  expiresAt: z.iso.datetime({ offset: true }),
});

/**
 * Where the caller's upload of a document id stands: no ticket yet, a ticket
 * without bytes, bytes not registered yet, or a registered document.
 */
const UPLOAD_STATES = ['none', 'reserved', 'uploaded', 'registered'] as const;
export type UploadState = (typeof UPLOAD_STATES)[number];

export const uploadStateSchema = z.object({ documentId: z.string(), state: z.enum(UPLOAD_STATES) });

/** The payload of `document.register`: a photo the caller uploaded becomes a document of the job. */
export const documentRegisterPayloadSchema = z.strictObject({
  documentId: idSchema,
  jobId: idSchema,
  /** The person who took the photo: another person's session leaves it waiting, never registers it. */
  uploaderId: idSchema,
  fileName: z.string().trim().min(1).max(255).refine(isStorableText, { message: 'unstorable_text' }),
});

/**
 * POST /api/field-sync/v1/uploads/discard-signature for a registered signature.
 * accepted removes it, replayed confirms the earlier discard, and version_conflict
 * means the signature is in use. Stop on office_changed too (filing or retention).
 * Never discard while a decision's outcome is unknown.
 */
export const discardSignatureRequestSchema = z.strictObject({ documentId: idSchema });
