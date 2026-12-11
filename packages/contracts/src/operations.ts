import { uuidSchema } from './uuid';
import { z } from './zod';

// The operation envelope of field sync v1 (decision record 0010): what a
// device sends to the operations address, online or offline. The server
// checks each operation against it before it looks at the kind. A field or a
// kind leaves or changes meaning only in `/v2/`.

/** The address every field sync v1 write goes to. */
export const FIELD_SYNC_OPERATIONS_PATH = '/api/field-sync/v1/operations';

/** A clock start, switch or end captured on the phone. */
export const TIME_TRANSITION_KIND = 'time.transition';
/** A new Arbeitsnachweis draft on a job with its photos. */
export const WORK_ARTIFACT_DRAFT_KIND = 'work_artifact.draft';
/** A job photo the person uploaded, registered as a document of the job once. */
export const DOCUMENT_REGISTER_KIND = 'document.register';
/** A take, use or return of material on a job's material line. */
export const MATERIAL_BOOKING_KIND = 'material.booking';
/** A `Zeitkorrektur` of the person's own recorded time, filed for the office to decide. */
export const TIME_CORRECTION_REQUEST_KIND = 'time.correction_request';
/** The customer's decision and signature on the exact Arbeitsnachweis revision they saw. */
export const WORK_ARTIFACT_CUSTOMER_DECISION_KIND = 'work_artifact.customer_decision';

/** A visit of an assigned job reported as erledigt, teilweise or nicht möglich. */
export const JOB_VISIT_OUTCOME_KIND = 'job.visit_outcome';

/** The most operations one request carries; a device sends a longer queue in several requests. */
const FIELD_SYNC_BATCH_LIMIT = 50;

const isoInstantSchema = z.iso.datetime({ offset: true }).transform((value) => new Date(value).toISOString());

export const fieldSyncEnvelopeSchema = z.strictObject({
  operationId: uuidSchema,
  kind: z.string().max(100),
  capturedAt: isoInstantSchema,
  sentAt: isoInstantSchema,
  organizationId: uuidSchema,
  actorUserId: uuidSchema.optional(),
  payload: z.unknown(),
});

export const fieldSyncBatchSchema = z.strictObject({
  operations: z.array(z.unknown()).min(1).max(FIELD_SYNC_BATCH_LIMIT),
});
