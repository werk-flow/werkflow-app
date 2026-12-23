import { isStorableText } from './storable-text';
import { uuidSchema } from './uuid';
import { WORK_ARTIFACT_AUTHORIZED_BY_MAX_LENGTH, workArtifactFieldIssues } from './work-artifact-field-rules';
import {
  WORK_ARTIFACT_AUTHORIZATION_CHANNELS,
  WORK_ARTIFACT_DRAFT_PHOTO_LIMIT,
  WORK_ARTIFACT_KINDS,
  WORK_ARTIFACT_MEASUREMENT_UNITS,
  WORK_ARTIFACT_PRICE_BASES,
} from './work-artifact-types';
import { z } from './zod';

// The payload of `work_artifact.draft` (decision record 0010). The web app's save schema
// (lib/work-artifacts/validation.ts) builds on the same fields and rules, so a draft from the phone
// and one saved online keep the same limits.

export const artifactText = z.string().trim().max(5000).optional();
const optionalUuid = uuidSchema.optional();

/** Postgres reads no written year 0, whatever its offset, and an offset can move an instant of year 1 into it. */
const isAfterYearZero = (value: string): boolean =>
  !value.startsWith('0000') && new Date(value).getUTCFullYear() >= 1;
const storableDate = z.string().date().refine(isAfterYearZero, 'unstorable_date');
const storableInstant = z.string().datetime({ offset: true }).refine(isAfterYearZero, 'unstorable_date');

const measurementLineSchema = z.object({
  id: optionalUuid,
  description: z.string().trim().max(500),
  location: z.string().trim().max(500).optional(),
  // Format and „above zero“ are a field rule (field-rules.ts), so the form marks the field too.
  quantity: z.string().max(20),
  unit: z.enum(WORK_ARTIFACT_MEASUREMENT_UNITS),
  note: z.string().trim().max(1000).optional(),
});
const MEASUREMENT_LINE_LIMIT = 200;

const workArtifactContentSchema = z.object({
  siteId: optionalUuid,
  instructionItemId: optionalUuid,
  summary: artifactText,
  customerStatement: artifactText,
  requiresCustomerResponse: z.boolean().optional(),
  requiresSignature: z.boolean().optional(),
  workDate: storableDate.optional(),
  progress: artifactText,
  peoplePresent: artifactText,
  weatherConditions: artifactText,
  siteConditions: artifactText,
  deliveries: artifactText,
  impediments: artifactText,
  decisions: artifactText,
  notableEvents: artifactText,
  visitStartedAt: storableInstant.optional(),
  visitEndedAt: storableInstant.optional(),
  performedWork: artifactText,
  outstandingWork: artifactText,
  materialsSummary: artifactText,
  nextVisitAt: storableInstant.optional(),
  measurementDate: storableDate.optional(),
  measurementLocation: z.string().trim().max(500).optional(),
  measurementNotes: artifactText,
  measurementLines: z.array(measurementLineSchema).max(MEASUREMENT_LINE_LIMIT).optional(),
  defectDescription: artifactText,
  defectSeverity: z.enum(['low', 'medium', 'high', 'critical']).optional(),
  defectLocation: z.string().trim().max(500).optional(),
  responsibleEmployeeRecordId: optionalUuid,
  responsibilityContext: z.string().trim().max(1000).optional(),
  dueDate: storableDate.optional(),
  defectState: z.enum(['open', 'in_progress', 'resolved']).optional(),
  proposedResolution: artifactText,
  resolutionSummary: artifactText,
  changeDescription: artifactText,
  changeReason: z.string().trim().max(2000).optional(),
  requestedByContext: z.string().trim().max(500).optional(),
  expectedLaborMinutes: z
    .string()
    .regex(/^\d{1,10}$/)
    .refine((value) => Number(value) <= 2_147_483_647, 'labor_minutes_out_of_range')
    .optional(),
  actualLaborMinutes: z
    .string()
    .regex(/^\d{1,10}$/)
    .refine((value) => Number(value) <= 2_147_483_647, 'labor_minutes_out_of_range')
    .optional(),
  expectedMaterialSummary: artifactText,
  actualMaterialSummary: artifactText,
  authorizationState: z.enum(['not_requested', 'requested', 'authorized', 'rejected']).optional(),
  authorizedBy: z.string().trim().max(WORK_ARTIFACT_AUTHORIZED_BY_MAX_LENGTH).optional(),
  authorizationChannel: z.enum(WORK_ARTIFACT_AUTHORIZATION_CHANNELS).optional(),
  authorizedOn: storableDate.optional(),
  priceBasis: z.enum(WORK_ARTIFACT_PRICE_BASES).optional(),
  scheduleImpact: artifactText,
});

export const saveWorkArtifactFields = z.object({
  artifactId: uuidSchema,
  revisionId: uuidSchema,
  expectedVersion: z.number().int().nonnegative().nullable(),
  targetType: z.enum(['job', 'project']),
  targetId: uuidSchema,
  kind: z.enum(WORK_ARTIFACT_KINDS),
  visibility: z.enum(['internal_only', 'customer_facing']),
  capturedAt: storableInstant,
  title: z.string().trim().max(160),
  content: workArtifactContentSchema,
  correctsRevisionId: optionalUuid,
  correctionReason: z.string().trim().min(3).max(1000).optional(),
  submit: z.boolean(),
  submitActionId: optionalUuid,
  /**
   * The device's last-change time of the draft this save comes from, when it comes from one: the
   * attach of that draft adopts this revision only for the same value (decision record 0010).
   */
  draftChangedAt: storableInstant.optional(),
});

type WorkArtifactRuleInput = Pick<
  z.infer<typeof saveWorkArtifactFields>,
  'kind' | 'title' | 'content' | 'visibility' | 'submit'
>;

/** Where a refinement reports a broken rule: the part of Zod's refinement context the rules use. */
type RuleIssueSink = {
  addIssue: (issue: { code: 'custom'; path: Array<string | number>; message: string }) => void;
};

/** The title, the kind's required fields, the visit window and the visibility rule: what the editor marks before a save. */
export function addFieldRuleIssues(value: WorkArtifactRuleInput, context: RuleIssueSink): void {
  for (const issue of workArtifactFieldIssues(value)) {
    const path =
      issue.field === 'title'
        ? ['title']
        : issue.field === 'measurementLineDescription'
          ? ['content', 'measurementLines', issue.line, 'description']
          : issue.field === 'measurementLineQuantity'
            ? ['content', 'measurementLines', issue.line, 'quantity']
            : ['content', issue.field];
    context.addIssue({ code: 'custom', path, message: issue.code });
  }
  if (
    value.visibility === 'internal_only' &&
    (value.content.requiresCustomerResponse || value.content.requiresSignature)
  ) {
    context.addIssue({ code: 'custom', path: ['visibility'], message: 'customer_visibility_required' });
  }
}

/** Whether every text in the value, however deep, is one the database can hold. */
function holdsStorableText(value: unknown): boolean {
  if (typeof value === 'string') return isStorableText(value);
  return typeof value !== 'object' || value === null || Object.values(value).every(holdsStorableText);
}

/**
 * A new Arbeitsnachweis draft on a job with its photos, as a phone sends it in
 * the field sync operation `work_artifact.draft`. It follows the draft rules
 * of a save and is never a submit. Each photo is a job document the same
 * person uploaded before, named by its id, with the id of its link.
 *
 * What the server cannot store as sent is invalid, so the phone keeps the draft
 * and shows the refusal: a field this version does not know, at any level, and
 * text or a date the database cannot hold.
 */
export const workArtifactDraftSchema = saveWorkArtifactFields
  .pick({
    artifactId: true,
    revisionId: true,
    kind: true,
    visibility: true,
    capturedAt: true,
    title: true,
  })
  .extend({
    content: workArtifactContentSchema
      .extend({
        measurementLines: z.array(measurementLineSchema.strict()).max(MEASUREMENT_LINE_LIMIT).optional(),
      })
      .strict(),
    /** The person who wrote the draft on the phone; only that person's session sends it. */
    authorId: uuidSchema,
    jobId: uuidSchema,
    photos: z
      .array(z.strictObject({ linkId: uuidSchema, documentId: uuidSchema }))
      .max(WORK_ARTIFACT_DRAFT_PHOTO_LIMIT),
  })
  .strict()
  .superRefine((value, context) => {
    addFieldRuleIssues({ ...value, submit: false }, context);
    if (!holdsStorableText(value)) context.addIssue({ code: 'custom', message: 'unstorable_text' });
    // The database reads a UUID in either case as the same one.
    const distinct = (ids: string[]): boolean =>
      new Set(ids.map((id) => id.toLowerCase())).size === ids.length;
    if (
      !distinct(value.photos.map((photo) => photo.linkId)) ||
      !distinct(value.photos.map((photo) => photo.documentId))
    ) {
      context.addIssue({ code: 'custom', path: ['photos'], message: 'photos_not_distinct' });
    }
  });

export type WorkArtifactDraftInput = z.infer<typeof workArtifactDraftSchema>;
