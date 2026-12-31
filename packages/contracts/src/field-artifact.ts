import { CUSTOMER_DECISION_TYPES } from './customer-decision-types';
import { uuidSchema } from './uuid';
import { saveWorkArtifactFields } from './work-artifact-draft';
import { WORK_ARTIFACT_MEASUREMENT_UNITS, WORK_ARTIFACT_PRICE_BASES } from './work-artifact-types';
import { z } from './zod';

const text = z.string().nullable();
const instant = z.iso.datetime({ offset: true });
const date = z.iso.date().nullable();
const fields = saveWorkArtifactFields.shape.content.shape;

/** The current customer-facing revision. A null decision means nobody has recorded one on this revision. */
export const fieldArtifactSchema = z.strictObject({
  artifactId: uuidSchema,
  revisionId: uuidSchema,
  revisionNumber: z.number().int().positive(),
  title: z.string(),
  capturedAt: instant,
  summary: text,
  customerStatement: text,
  requiresCustomerResponse: z.boolean(),
  requiresSignature: z.boolean(),
  decision: z.enum(CUSTOMER_DECISION_TYPES).nullable(),
  attachments: z.array(
    z.strictObject({
      documentId: uuidSchema,
      name: z.string(),
      kind: z.enum(['supporting_evidence', 'closure_proof']),
    }),
  ),
  content: z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('site_diary'),
      workDate: date,
      progress: text,
      peoplePresent: text,
      weatherConditions: text,
      siteConditions: text,
      deliveries: text,
      impediments: text,
      decisions: text,
      notableEvents: text,
    }),
    z.strictObject({
      kind: z.literal('work_report'),
      visitStartedAt: instant.nullable(),
      visitEndedAt: instant.nullable(),
      performedWork: text,
      outstandingWork: text,
      materialsSummary: text,
      nextVisitAt: instant.nullable(),
    }),
    z.strictObject({
      kind: z.literal('measurement'),
      measurementDate: date,
      measurementLocation: text,
      measurementNotes: text,
      measurementLines: z.array(
        z.strictObject({
          description: z.string(),
          location: text,
          quantity: z.number(),
          unit: z.enum(WORK_ARTIFACT_MEASUREMENT_UNITS),
          note: text,
        }),
      ),
    }),
    z.strictObject({
      kind: z.literal('defect'),
      defectDescription: z.string(),
      defectSeverity: fields.defectSeverity.unwrap(),
      defectLocation: z.string(),
      responsibilityContext: text,
      dueDate: date,
      defectState: fields.defectState.unwrap(),
      proposedResolution: text,
      resolutionSummary: text,
    }),
    z.strictObject({
      kind: z.literal('change_work'),
      changeDescription: z.string(),
      changeReason: z.string(),
      requestedByContext: z.string(),
      expectedLaborMinutes: z.number().int().nullable(),
      actualLaborMinutes: z.number().int().nullable(),
      expectedMaterialSummary: text,
      actualMaterialSummary: text,
      authorizationState: fields.authorizationState.unwrap(),
      authorizedBy: text,
      authorizationChannel: fields.authorizationChannel.unwrap().nullable(),
      authorizedOn: date,
      priceBasis: z.enum(WORK_ARTIFACT_PRICE_BASES).nullable(),
      scheduleImpact: text,
    }),
  ]),
});

export type FieldArtifact = z.infer<typeof fieldArtifactSchema>;
