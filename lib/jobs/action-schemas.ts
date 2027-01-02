import { z } from '@/lib/zod';

import type { AssignmentApproval } from '@/lib/qualifications/types';
import { Constants } from '@werkflow/database-types';
import { uuidSchema } from '@/lib/validation/uuid';

// Boundary schemas of the job Server Actions in ./actions.ts. The arguments
// arrive from the network unchecked; each field is bounded here before use.
// Blank strings keep their meaning (an empty id clears a reference, a blank
// title reaches the `title_or_description_required` check).

export const MAX_JOB_ASSIGNMENTS = 200;

const MAX_MINUTES = 100_000;

export const blankableUuidSchema = uuidSchema.or(z.literal(''));
export const blankableIsoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .or(z.literal(''));
const minutesSchema = z.number().int().min(0).max(MAX_MINUTES);

/** A qualification override as the assignment dialog sends it. */
export const assignmentApprovalSchema = z
  .object({
    fingerprint: z.string().max(500),
    reason: z.string().max(2000),
    teamSourceId: uuidSchema.nullish(),
  })
  .transform(
    ({ teamSourceId, ...approval }): AssignmentApproval =>
      teamSourceId === undefined ? approval : { ...approval, teamSourceId },
  );

/** A manager's reason for the planning conflicts they saw, for the fingerprint of that assessment. */
export const planningApprovalSchema = z
  // The reason fits planning_occurrence_assessments.override_reason.
  .object({ fingerprint: z.string().length(64), reason: z.string().trim().min(8).max(500) })
  .nullish();

const jobFieldsShape = {
  title: z.string().max(500),
  description: z.string().max(20_000).nullish(),
  clientId: blankableUuidSchema.nullish(),
  projectId: blankableUuidSchema.nullish(),
  jobNumber: z.string().max(100).nullish(),
  // jobs_source_number_check: trimmed, at most 100 characters; empty means none.
  sourceNumber: z.string().trim().max(100).nullish(),
  priority: z.enum(Constants.public.Enums.job_priority).optional(),
  plannedWorkingMinutes: minutesSchema.nullish(),
  location: z.string().max(1000).nullish(),
  siteId: blankableUuidSchema.nullish(),
  contactId: blankableUuidSchema.nullish(),
  selectedUserIds: z.array(uuidSchema).max(MAX_JOB_ASSIGNMENTS).optional(),
  assignmentApproval: assignmentApprovalSchema.nullish(),
  assignmentTeamSourceId: uuidSchema.nullish(),
  templateVersionId: blankableUuidSchema.optional(),
  planningApproval: planningApprovalSchema,
};

export const createJobInputSchema = z.object({
  ...jobFieldsShape,
  plannedDate: blankableIsoDateSchema.optional(),
  plannedTime: z.string().max(20).optional(),
  estimatedDurationMinutes: minutesSchema.optional(),
});

// What an edit opened with, as the reader returned it: a stored value may be older than today's rules.
const openedText = z.string().nullable();
const openedMinutes = z.number().int().nullable();
const openedJobSchema = z
  .strictObject({
    title: z.string(),
    description: openedText,
    clientId: uuidSchema.nullable(),
    projectId: uuidSchema.nullable(),
    jobNumber: openedText,
    sourceNumber: openedText,
    priority: z.enum(Constants.public.Enums.job_priority),
    plannedDate: z.string().date().nullable(),
    plannedTime: openedText,
    estimatedDurationMinutes: openedMinutes,
    plannedWorkingMinutes: openedMinutes,
    location: openedText,
    siteId: uuidSchema.nullable(),
    contactId: uuidSchema.nullable(),
    selectedUserIds: z.array(uuidSchema),
  })
  .partial();
/** The edited fields of a job with the values its form opened with. */
export type OpenedJobValues = z.input<typeof openedJobSchema>;

const jobEditSchema = z.object({
  ...jobFieldsShape,
  title: jobFieldsShape.title.optional(),
  plannedDate: blankableIsoDateSchema.nullish(),
  plannedTime: z.string().max(20).nullish(),
  estimatedDurationMinutes: minutesSchema.nullish(),
  expected: openedJobSchema.optional(),
});

const RELATION_FIELDS: readonly string[] = [
  'clientId',
  'siteId',
  'contactId',
] satisfies (keyof OpenedJobValues)[];

/**
 * An edit with opened values names one for each field it changes, and no other. A new project or customer can
 * replace the customer, site and contact. Only a project picker may omit relations it cannot show.
 */
function hasOpenedValues({ expected, ...edit }: z.output<typeof jobEditSchema>): boolean {
  if (!expected) return true;
  const projectOnly = edit.projectId !== undefined && Object.keys(edit).length === 1;
  const relinks = edit.projectId !== undefined || edit.clientId !== undefined;
  return openedJobSchema.keyof().options.every((field) => {
    if (projectOnly && RELATION_FIELDS.includes(field)) return true;
    const changes = edit[field] !== undefined || (relinks && RELATION_FIELDS.includes(field));
    return changes === (expected[field] !== undefined);
  });
}

export const updateJobArgumentsSchema = z.object({
  jobId: uuidSchema,
  input: jobEditSchema.refine(hasOpenedValues),
});

export const updateJobAssignmentsArgumentsSchema = z.object({
  jobId: uuidSchema,
  selectedUserIds: z.array(uuidSchema).max(MAX_JOB_ASSIGNMENTS * 2),
  approval: assignmentApprovalSchema.nullish(),
  teamSourceId: uuidSchema.nullish(),
  planningApproval: planningApprovalSchema,
});

/** A job number from the route segment, still URI-encoded. */
export const jobNumberLookupSchema = z.string().max(300);
