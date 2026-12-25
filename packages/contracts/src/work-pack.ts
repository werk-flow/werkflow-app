import { z } from './zod';

export const FIELD_WORK_PACK_LIST_LIMIT = 500;
export type WorkPackList<Item> = { items: Item[]; overflow: boolean };
export function boundWorkPackList<Item>(items: readonly Item[]): WorkPackList<Item> {
  return {
    items: items.slice(0, FIELD_WORK_PACK_LIST_LIMIT),
    overflow: items.length > FIELD_WORK_PACK_LIST_LIMIT,
  };
}

const nullableText = z.string().nullable();
const workPackListSchema = <Item extends z.ZodType>(item: Item) =>
  z.object({ items: z.array(item).max(FIELD_WORK_PACK_LIST_LIMIT), overflow: z.boolean() });

const fieldJobDocumentSchema = z.object({ id: z.string(), name: z.string() });

export const fieldJobDocumentsSchema = workPackListSchema(
  fieldJobDocumentSchema.extend({ signedUrl: z.string() }),
);
export type FieldJobDocuments = z.infer<typeof fieldJobDocumentsSchema>;

/** Only the facts an assigned employee may read, with an explicit bound on each list. */
export const fieldWorkPackSchema = z.object({
  version: z.string(),
  confirmedAt: z.iso.datetime({ offset: true }),
  validUntil: z.iso.datetime({ offset: true }),
  userId: z.string(),
  organizationId: z.string(),
  job: z.object({
    id: z.string(),
    jobNumber: nullableText,
    sourceNumber: z.string().optional(),
    title: z.string(),
    requestedOutcome: nullableText,
    priority: z.enum(['niedrig', 'mittel', 'hoch']),
    plannedDate: nullableText,
    plannedTime: nullableText,
    plannedWorkingMinutes: z.number().nullable(),
    customerName: nullableText,
    customerPhone: nullableText,
    siteName: nullableText,
    siteAddress: nullableText,
    accessNotes: nullableText,
    contactName: nullableText,
    contactRole: nullableText,
    contactPhone: nullableText,
    project: z.object({ id: z.string(), name: z.string(), projectNumber: z.string() }).nullable(),
  }),
  executionState: z.string(),
  executionVersion: z.number().int().nonnegative(),
  nextAction: z.string(),
  instructions: workPackListSchema(
    z.object({
      id: z.string(),
      content: z.string(),
      itemKind: z.string(),
      groupLabel: nullableText,
      notes: nullableText,
      requirementState: z.string(),
      isCompleted: z.boolean(),
      completionVersion: z.number(),
    }),
  ),
  evidence: workPackListSchema(
    z.object({
      id: z.string(),
      revisionId: z.string(),
      kind: z.string(),
      status: z.string(),
      title: z.string(),
    }),
  ),
  documents: workPackListSchema(fieldJobDocumentSchema),
  materialLines: workPackListSchema(
    z.object({
      id: z.string(),
      itemId: z.string(),
      name: z.string(),
      unit: z.string(),
      plannedQuantity: z.number(),
      /** The caller's own bookings on the line. */
      takenQuantity: z.number(),
      usedQuantity: z.number(),
      returnedQuantity: z.number(),
      /** Additive: older apps ignore these. The job's totals over every person's bookings. */
      jobTakenQuantity: z.number(),
      jobUsedQuantity: z.number(),
      jobReturnedQuantity: z.number(),
      /** The Lager to take the line from, or null when the office named none. */
      preferredLocation: z.object({ id: z.string(), name: z.string() }).nullable(),
    }),
  ),
  ownTime: workPackListSchema(
    z.object({ id: z.string(), entryType: z.string(), timestamp: z.string(), jobId: nullableText }),
  ),
  blockers: workPackListSchema(
    z.object({
      id: z.string(),
      kind: z.string(),
      reason: nullableText,
      details: nullableText,
      nextReviewDate: nullableText,
    }),
  ),
});
export type FieldWorkPack = z.infer<typeof fieldWorkPackSchema>;
