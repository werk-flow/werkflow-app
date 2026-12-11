import { uuidSchema } from './uuid';
import { z } from './zod';

// The payload of `job.visit_outcome` and the gates its refusal names (decision
// record 0010, the visit outcome amendment): the field worker reports a visit
// of an assigned job as erledigt, teilweise or nicht möglich. A field, an
// outcome or a gate leaves or changes meaning only in `/v2/`.

/** Why a visit could not take place: Kunde nicht angetroffen, kein Zutritt, Kunde lehnt ab, anderer Grund. */
export const JOB_VISIT_NOT_POSSIBLE_REASONS = [
  'customer_absent',
  'no_access',
  'customer_declined',
  'other',
] as const;

/** One id, one job: an id is compared in its canonical lowercase form, as Postgres stores it. */
const jobIdSchema = uuidSchema.transform((value) => value.toLowerCase());
/**
 * Whether Postgres text can hold it: no NUL character and no unpaired UTF-16
 * surrogate. Other text is invalid, never a retry that holds the batch.
 */
function isStorableText(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const unit = text.charCodeAt(index);
    if (unit === 0) return false;
    if (unit >= 0xdc00 && unit <= 0xdfff) return false;
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = text.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      index += 1;
    }
  }
  return true;
}

const reportTextSchema = z
  .string()
  .trim()
  .min(3)
  .max(1000)
  .refine(isStorableText, { message: 'unstorable_text' });

/**
 * `done` completes execution when the gates pass. `partial` names what is
 * left; `not_possible` names why, with a note for another reason. Both
 * interrupt work in progress and ask the office to check the visit.
 */
export const jobVisitOutcomePayloadSchema = z
  .discriminatedUnion('outcome', [
    z.strictObject({ outcome: z.literal('done'), jobId: jobIdSchema }),
    z.strictObject({ outcome: z.literal('partial'), jobId: jobIdSchema, openPoint: reportTextSchema }),
    z.strictObject({
      outcome: z.literal('not_possible'),
      jobId: jobIdSchema,
      reason: z.enum(JOB_VISIT_NOT_POSSIBLE_REASONS),
      note: reportTextSchema.nullable(),
    }),
  ])
  .refine((payload) => payload.outcome !== 'not_possible' || payload.reason !== 'other' || payload.note, {
    message: 'note_required',
  });
export type JobVisitOutcomePayload = z.infer<typeof jobVisitOutcomePayloadSchema>;
export type JobVisitNotPossibleReason = (typeof JOB_VISIT_NOT_POSSIBLE_REASONS)[number];

/**
 * The gates that keep `done` from completing, as `conflict` `completion_blocked`
 * lists them: the job's running clock, open required instructions, reopened
 * predecessors, missing required evidence, open blockers, open completion
 * dependencies, and, for work not yet in progress, open start dependencies.
 */
export type CompletionGate =
  | 'running_clock'
  | 'open_required_instructions'
  | 'reopened_predecessors'
  | 'missing_evidence'
  | 'open_blockers'
  | 'open_completion_dependencies'
  | 'open_start_dependencies';
