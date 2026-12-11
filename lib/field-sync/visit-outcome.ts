import 'server-only';

import type { ActionContext } from '@/lib/org/action-context';
import { recordVisitOutcomeAs, type VisitOutcomeRefusal } from '@/lib/work-lifecycle/execution-core';
import { FORBIDDEN, INVALID, UNAVAILABLE, type FieldSyncVerdict } from '@werkflow/contracts/outcomes';
import { jobVisitOutcomePayloadSchema, type CompletionGate } from '@werkflow/contracts/visit-outcome';

// The `job.visit_outcome` operation of field sync v1: the field worker
// reports a visit of an assigned job as erledigt, teilweise or nicht möglich,
// possibly without signal, through the lifecycle core of the web's field
// work pack (decision record 0010, the visit outcome amendment). The
// envelope's operation id is the report's retry key and `capturedAt` the
// moment the worker reported. Server state wins: a job the office closed
// after the report is a conflict the device shows with the server's state.

/** A blocked `done` names the gates that keep execution from completing. */
export type VisitOutcomeVerdict = FieldSyncVerdict & { gates?: CompletionGate[] };

/** Every refusal of the core, with its outcome. TypeScript fails on an unmapped code. */
const REFUSAL_VERDICTS: Record<Exclude<VisitOutcomeRefusal, 'completion_blocked'>, FieldSyncVerdict> = {
  invalid_input: INVALID,
  // Not assigned to the job, or no longer an active member.
  not_authorized: FORBIDDEN,
  // An id the organization does not hold: another organization's, or never there.
  job_not_found: { outcome: 'rejected', code: 'not_found' },
  // Cancelled or finished before the worker reported.
  job_closed: FORBIDDEN,
  // Cancelled or finished by the office after the worker reported.
  office_changed: { outcome: 'conflict', code: 'office_changed' },
  idempotency_conflict: { outcome: 'rejected', code: 'idempotency_conflict' },
  state_moved: { outcome: 'conflict', code: 'version_conflict' },
  write_failed: UNAVAILABLE,
};

/** Records one `job.visit_outcome` operation for a caller whose membership in the organization is established. */
export async function replayVisitOutcome(
  context: ActionContext,
  operation: { operationId: string; capturedAt: string; payload: unknown },
): Promise<VisitOutcomeVerdict> {
  const payload = jobVisitOutcomePayloadSchema.safeParse(operation.payload);
  if (!payload.success) return INVALID;
  const result = await recordVisitOutcomeAs(context, {
    operationId: operation.operationId,
    capturedAt: operation.capturedAt,
    payload: payload.data,
  });
  if (!result.success) {
    if (result.error === 'completion_blocked')
      return { outcome: 'conflict', code: 'completion_blocked', gates: result.gates };
    return REFUSAL_VERDICTS[result.error];
  }
  return result.replayed
    ? { outcome: 'replayed', code: 'replayed' }
    : { outcome: 'accepted', code: 'accepted' };
}
