import { uuidSchema } from './uuid';
import { z } from './zod';

// The customer's decision on one exact Arbeitsnachweis revision, with the
// signer and, when the customer signed, the signature document: the web
// records it with the „Speichern“ of its dialog, the phone with a
// `work_artifact.customer_decision` operation (decision record 0010). A
// revision holds at most one decision.

/** The customer's answer to a customer-facing revision. */
export const CUSTOMER_DECISION_TYPES = [
  'customer_acknowledged',
  'customer_reserved',
  'customer_refused',
] as const;

type CustomerDecisionType = (typeof CUSTOMER_DECISION_TYPES)[number];

/** A refusal or a reservation states the customer's reason. */
export function customerDecisionNeedsReason(decision: CustomerDecisionType): boolean {
  return decision !== 'customer_acknowledged';
}

/** The fields both paths send. The revision is the one the customer saw; its id binds the content. */
export const customerDecisionFieldsSchema = z.object({
  artifactId: uuidSchema,
  revisionId: uuidSchema,
  decision: z.enum(CUSTOMER_DECISION_TYPES),
  reason: z.string().trim().min(3).max(2000).optional(),
  signer: z.object({
    name: z.string().trim().min(2).max(200),
    role: z.string().trim().max(200).optional(),
    relationship: z.string().trim().min(1).max(200),
  }),
  /** The signature's action id, made once by the client, and its uploaded document. */
  signature: z.object({ actionId: uuidSchema, documentId: uuidSchema }).optional(),
});

/**
 * The payload of `work_artifact.customer_decision`. The envelope's operation
 * id is the decision's id, so the signature's id differs from it. The
 * signature document is the person's upload reserved for this revision
 * (`POST /api/field-sync/v1/uploads` with `signature`) and registered with
 * `document.register` before.
 */
export const customerDecisionPayloadSchema = z
  .strictObject({
    ...customerDecisionFieldsSchema.shape,
    /** The person who took the decision on the phone: another person's session leaves it waiting. */
    recorderId: uuidSchema,
    signer: z.strictObject(customerDecisionFieldsSchema.shape.signer.shape),
    signature: z.strictObject({ actionId: uuidSchema, documentId: uuidSchema }).optional(),
  })
  .superRefine((value, context) => {
    if (customerDecisionNeedsReason(value.decision) && !value.reason) {
      context.addIssue({ code: 'custom', path: ['reason'], message: 'reason_required' });
    }
  });
