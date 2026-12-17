import { z } from '@/lib/zod';
import { Constants } from '@werkflow/database-types';
import { uuidSchema } from '@/lib/validation/uuid';
import { WORK_ARTIFACT_AUTHORIZED_BY_MAX_LENGTH, workArtifactFieldIssues } from './field-rules';
import { customerDecisionFieldsSchema } from '@werkflow/contracts/customer-decision';
import { customerDecisionNeedsReason } from '@werkflow/contracts/customer-decision-types';
import {
  WORK_ARTIFACT_AUTHORIZATION_CHANNELS,
  WORK_ARTIFACT_DRAFT_PHOTO_LIMIT,
  WORK_ARTIFACT_KINDS,
  WORK_ARTIFACT_MEASUREMENT_UNITS,
  WORK_ARTIFACT_PRICE_BASES,
  type WorkArtifactActionType,
  type WorkArtifactReviewActionType,
} from './types';

export const saveWorkArtifactSchema = saveWorkArtifactFields.superRefine((value, context) => {
  addFieldRuleIssues(value, context);
  if (value.submit && !value.submitActionId) {
    context.addIssue({ code: 'custom', path: ['submitActionId'], message: 'submit_action_required' });
  }
  if (Boolean(value.correctsRevisionId) !== Boolean(value.correctionReason)) {
    context.addIssue({ code: 'custom', path: ['correctsRevisionId'], message: 'correction_pair_required' });
    context.addIssue({ code: 'custom', path: ['correctionReason'], message: 'correction_pair_required' });
  }
});

export const voidWorkArtifactSchema = z.object({
  artifactId: uuidSchema,
  actionId: uuidSchema,
  expectedVersion: z.number().int().nonnegative(),
  reason: z.string().trim().min(3).max(2000),
});

/** The review steps a single action records; a customer decision goes through its own schema below. */
const WORK_ARTIFACT_REVIEW_ACTION_TYPES = [
  'review_requested',
  'review_withdrawn',
  'internal_approved',
  'internal_rejected',
  'correction_requested',
] as const satisfies readonly WorkArtifactReviewActionType[];

export const workArtifactActionSchema = z
  .object({
    artifactId: uuidSchema,
    revisionId: uuidSchema,
    actionId: uuidSchema,
    expectedVersion: z.number().int().positive(),
    actionType: z.enum(WORK_ARTIFACT_REVIEW_ACTION_TYPES),
    reason: z.string().trim().min(3).max(2000).optional(),
    comment: artifactText,
  })
  .superRefine((value, context) => {
    const reasonRequired: WorkArtifactActionType[] = ['internal_rejected', 'correction_requested'];
    if (reasonRequired.includes(value.actionType) && !value.reason) {
      context.addIssue({ code: 'custom', path: ['reason'], message: 'reason_required' });
    }
  });

/**
 * The customer's decision on the current revision with the signer and, when
 * the customer signed, the reserved signature upload: one save records both.
 */
export const workArtifactCustomerDecisionSchema = customerDecisionFieldsSchema
  .extend({
    expectedVersion: z.number().int().positive(),
    decisionActionId: uuidSchema,
  })
  .superRefine((value, context) => {
    if (customerDecisionNeedsReason(value.decision) && !value.reason) {
      context.addIssue({ code: 'custom', path: ['reason'], message: 'reason_required' });
    }
    if (value.signature?.actionId === value.decisionActionId) {
      context.addIssue({ code: 'custom', path: ['signature'], message: 'distinct_action_ids_required' });
    }
  });

export const workArtifactTargetSchema = z.object({
  targetType: z.enum(['job', 'project']),
  targetId: uuidSchema,
});

const optionalDescription = z.string().trim().max(1000).optional();

export const linkWorkArtifactDocumentSchema = z.object({
  artifactId: uuidSchema,
  revisionId: uuidSchema,
  linkId: uuidSchema,
  expectedVersion: z.number().int().nonnegative(),
  documentId: uuidSchema,
  relation: z.enum(Constants.public.Enums.work_artifact_document_relation),
  description: optionalDescription,
});

export const linkWorkArtifactSourceSchema = z
  .object({
    artifactId: uuidSchema,
    revisionId: uuidSchema,
    linkId: uuidSchema,
    expectedVersion: z.number().int().nonnegative(),
    timeEntryId: optionalUuid,
    timeSegmentId: optionalUuid,
    inventoryMovementId: optionalUuid,
    description: optionalDescription,
  })
  .refine(
    (value) =>
      [value.timeEntryId, value.timeSegmentId, value.inventoryMovementId].filter(Boolean).length === 1,
    { message: 'exactly_one_source_required' },
  );

export const fulfillInstructionEvidenceSchema = z
  .object({
    fulfillmentId: uuidSchema,
    evidenceRequirementId: uuidSchema,
    documentId: optionalUuid,
    artifactRevisionId: optionalUuid,
    note: z.string().trim().max(2000).optional(),
  })
  .refine((value) => Boolean(value.documentId) !== Boolean(value.artifactRevisionId), {
    message: 'exactly_one_evidence_required',
  });

export const removeInstructionEvidenceFulfillmentSchema = z.object({
  fulfillmentId: uuidSchema,
  expectedVersion: z.number().int().nonnegative(),
  reason: z.string().trim().min(3).max(2000),
});
