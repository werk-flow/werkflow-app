import {
  jobVisitOutcomePayloadSchema,
  type CompletionGate,
  type JobVisitNotPossibleReason,
  type JobVisitOutcomePayload,
} from '@werkflow/contracts/visit-outcome';
import type { FieldWorkPack } from '@werkflow/contracts/work-pack';
import type { LiveClockState } from '@werkflow/domain/clock-state';
import { ownClockCountsOnJob } from '@werkflow/domain/own-job-clock';

/** What the person has said so far. Nothing is chosen for them. */
export type OutcomeForm = {
  outcome: JobVisitOutcomePayload['outcome'] | null;
  openPoint: string;
  reason: JobVisitNotPossibleReason | null;
  note: string;
};

/** The form of a new report, or of one its person changes. */
export function outcomeForm(held: JobVisitOutcomePayload | null): OutcomeForm {
  return {
    outcome: held?.outcome ?? null,
    openPoint: held?.outcome === 'partial' ? held.openPoint : '',
    reason: held?.outcome === 'not_possible' ? held.reason : null,
    note: (held?.outcome === 'not_possible' && held.note) || '',
  };
}

export type OutcomeProblem = 'openPoint' | 'reason' | 'note';

/** The report a form says, by the server's own contract, or the field that keeps it from being one. */
export function reportOf(
  jobId: string,
  { outcome, openPoint, reason, note }: OutcomeForm,
): { report: JobVisitOutcomePayload; problem: null } | { report: null; problem: OutcomeProblem | null } {
  if (outcome === 'not_possible' && !reason) return { report: null, problem: 'reason' };
  const said = {
    done: {},
    partial: { openPoint },
    not_possible: { reason, note: note.trim() || null },
  };
  const { data } = jobVisitOutcomePayloadSchema.safeParse(outcome && { outcome, jobId, ...said[outcome] });
  if (data) return { report: data, problem: null };
  return {
    report: null,
    problem: outcome === 'partial' ? 'openPoint' : outcome === 'not_possible' ? 'note' : null,
  };
}

/**
 * The gates the phone already sees in what it holds, in the order of the web's list. They warn before the
 * tap. Only the server decides: it knows more, and what the phone holds may be old.
 */
export function knownGates(
  { job, instructions, blockers }: Pick<FieldWorkPack, 'job' | 'instructions' | 'blockers'>,
  clock: LiveClockState | null,
): CompletionGate[] {
  const gates: CompletionGate[] = [];
  if (clock && ownClockCountsOnJob(clock, job.id)) gates.push('running_clock');
  if (instructions.items.some((item) => item.requirementState === 'required' && !item.isCompleted))
    gates.push('open_required_instructions');
  // A parked job counts too: the server keeps parking among the blockers.
  if (blockers.items.length > 0) gates.push('open_blockers');
  return gates;
}
