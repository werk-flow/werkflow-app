import 'server-only';

import type { ActionFailure, ActionResult } from '@/lib/action-result';
import type { ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { logError } from '@/lib/logging';
import { z } from '@/lib/zod';
import { uuidSchema } from '@/lib/validation/uuid';
import type { Database } from '@werkflow/database-types';
import type { CompletionGate, JobVisitOutcomePayload } from '@werkflow/contracts/visit-outcome';

import { mapWorkError } from './read-errors';
import { WORK_EXECUTION_STATES } from './types';

// The execution lifecycle steps an assigned employee takes in the field, for a
// caller whose organization and role are established: the web's Server Action
// (`./actions`) and the field sync route (`lib/field-sync/visit-outcome.ts`)
// call these with the caller they resolved. The database functions own the
// role, assignment, state and gate checks.

export const transitionInputSchema = z.object({
  targetType: z.enum(['job', 'project']),
  targetId: uuidSchema,
  expectedVersion: z.number().int().nonnegative(),
  toState: z.enum(WORK_EXECUTION_STATES),
  reason: z.string().trim().min(3).max(1000).optional(),
  overrideGates: z.boolean().optional(),
});

type WorkTransition = Database['public']['Functions']['transition_work_execution']['Returns'][number];
// The state and version the caller continues from; a row without them is no completed step.
const workTransitionStepSchema = z.object({
  execution_state: z.enum(WORK_EXECUTION_STATES),
  execution_version: z.number().int().nonnegative(),
});
export type WorkTransitionResult = ActionResult<{ transition: WorkTransition }>;

/** Moves a job or project to another execution state at the version the caller saw. */
export async function transitionWorkExecutionAs(
  context: ActionContext,
  input: z.infer<typeof transitionInputSchema>,
): Promise<WorkTransitionResult> {
  // One transition answers one row.
  const { data, error } = await createSupabaseAdminClient()
    .rpc('transition_work_execution', {
      p_organization_id: context.orgId,
      p_actor_id: context.userId,
      p_target_type: input.targetType,
      p_target_id: input.targetId,
      p_expected_version: input.expectedVersion,
      p_to_state: input.toState,
      ...(input.reason !== undefined ? { p_reason: input.reason } : {}),
      p_override_gates: input.overrideGates ?? false,
    })
    .single();
  if (error) return { success: false, error: mapWorkError('transitionWorkExecution: write failed', error) };
  const step = workTransitionStepSchema.safeParse(data);
  if (!step.success) {
    logError('transitionWorkExecutionAs: unexpected answer', step.error);
    return { success: false, error: 'work_action_failed' };
  }
  return { success: true, transition: { ...data, ...step.data } };
}

/** Every way a visit report writes nothing. */
export type VisitOutcomeRefusal =
  | 'invalid_input'
  | 'not_authorized'
  | 'job_not_found'
  | 'job_closed'
  | 'office_changed'
  | 'completion_blocked'
  | 'idempotency_conflict'
  | 'state_moved'
  | 'write_failed';

type VisitOutcomeResult =
  | ActionResult<{ replayed: boolean }, Exclude<VisitOutcomeRefusal, 'completion_blocked'>>
  | (ActionFailure<'completion_blocked'> & { gates: CompletionGate[] });

/** The database function's refusals by their message; anything else is a write that did not complete. */
const REFUSALS_BY_MESSAGE: Readonly<Record<string, Exclude<VisitOutcomeRefusal, 'completion_blocked'>>> = {
  job_visit_invalid_input: 'invalid_input',
  work_transition_reason_required: 'invalid_input',
  job_visit_not_authorized: 'not_authorized',
  work_transition_not_authorized: 'not_authorized',
  job_visit_job_not_found: 'job_not_found',
  job_visit_job_closed: 'job_closed',
  job_visit_office_changed: 'office_changed',
  attempt_changed: 'idempotency_conflict',
  // The report holds the job's lock, so these mean a lifecycle change the report did not expect.
  work_transition_stale_version: 'state_moved',
  work_transition_not_allowed: 'state_moved',
  work_transition_same_state: 'state_moved',
};

/** The gate snapshot's counter names, as the completion refusal lists those above zero. */
const GATE_OF_SNAPSHOT_KEY: Readonly<Record<string, CompletionGate>> = {
  activeJobClocks: 'running_clock',
  incompleteRequiredInstructions: 'open_required_instructions',
  reopenedInstructionPredecessors: 'reopened_predecessors',
  incompleteInstructionEvidence: 'missing_evidence',
  openBlockers: 'open_blockers',
  openCompletionDependencies: 'open_completion_dependencies',
  openStartDependencies: 'open_start_dependencies',
};

function failingGates(detail: string | undefined): CompletionGate[] {
  return (detail ?? '').split(',').flatMap((key) => {
    const gate = GATE_OF_SNAPSHOT_KEY[key.trim()];
    return gate ? [gate] : [];
  });
}

const visitOutcomeAnswerSchema = z.object({ replayed: z.boolean() });

/**
 * Records the caller's report of a visit of their assigned job, with its
 * lifecycle step, once per operation id: `done` completes execution,
 * resuming it first, or names the failing gates; `partial` and
 * `not_possible` interrupt work in progress and put „Besuch prüfen“ into
 * Aufgaben for Admin and Büro.
 */
export async function recordVisitOutcomeAs(
  context: ActionContext,
  report: { operationId: string; capturedAt: string; payload: JobVisitOutcomePayload },
): Promise<VisitOutcomeResult> {
  const { payload } = report;
  const { data, error } = await createSupabaseAdminClient().rpc(
    'record_job_visit_outcome',
    rpcArgs('record_job_visit_outcome', {
      p_organization_id: context.orgId,
      p_actor_id: context.userId,
      p_operation_id: report.operationId,
      p_job_id: payload.jobId,
      p_outcome: payload.outcome,
      p_open_point: payload.outcome === 'partial' ? payload.openPoint : null,
      p_not_possible_reason: payload.outcome === 'not_possible' ? payload.reason : null,
      p_note: payload.outcome === 'not_possible' ? payload.note : null,
      p_captured_at: report.capturedAt,
    }),
  );
  if (error) {
    if (error.message === 'job_visit_completion_blocked')
      return { success: false, error: 'completion_blocked', gates: failingGates(error.details) };
    const refusal = REFUSALS_BY_MESSAGE[error.message];
    if (refusal) return { success: false, error: refusal };
    logError('recordVisitOutcomeAs: report failed', error);
    return { success: false, error: 'write_failed' };
  }
  const answer = visitOutcomeAnswerSchema.safeParse(data);
  if (!answer.success) {
    logError('recordVisitOutcomeAs: unexpected answer', answer.error);
    return { success: false, error: 'write_failed' };
  }
  return { success: true, replayed: answer.data.replayed };
}
