import {
  fieldSyncBatchSchema,
  fieldSyncEnvelopeSchema,
  JOB_VISIT_OUTCOME_KIND,
} from '@werkflow/contracts/operations';
import type { FieldSyncVerdict } from '@werkflow/contracts/outcomes';
import { jobVisitOutcomePayloadSchema, type CompletionGate } from '@werkflow/contracts/visit-outcome';

// How the visits of one owner of the stand-in server ended. The rules are the server's in short: a report
// counts once by its id, „done“ waits for its gates and closes the job, and a closed job takes no other one.

type Verdict = FieldSyncVerdict & { gates?: CompletionGate[] };

export function createStandInOutcomes(
  owner: { userId: string; organizationId: string },
  assigned: (jobId: string) => boolean,
) {
  const taken = new Map<string, { jobId: string; outcome: string }>();
  /** The state each reported job is in since. */
  const states = new Map<string, string>();

  function record(
    operation: unknown,
    blocked: boolean | 'changed',
    runsOn: (jobId: string) => boolean,
  ): Verdict & { operationId: string } {
    const { operationId, payload, actorUserId, organizationId } = fieldSyncEnvelopeSchema.parse(operation);
    const { jobId, outcome } = jobVisitOutcomePayloadSchema.parse(payload);
    if (actorUserId !== owner.userId || organizationId !== owner.organizationId || !assigned(jobId))
      return { operationId, outcome: 'rejected', code: 'forbidden' };
    if (taken.has(operationId)) return { operationId, outcome: 'replayed', code: 'replayed' };
    if (states.get(jobId) === 'execution_complete')
      return { operationId, outcome: 'conflict', code: 'office_changed' };
    if (blocked === 'changed') return { operationId, outcome: 'conflict', code: 'version_conflict' };
    const gates: CompletionGate[] = [];
    if (runsOn(jobId)) gates.push('running_clock');
    if (blocked) gates.push('missing_evidence');
    if (outcome === 'done' && gates.length > 0)
      return { operationId, outcome: 'conflict', code: 'completion_blocked', gates };
    taken.set(operationId, { jobId, outcome });
    states.set(jobId, outcome === 'done' ? 'execution_complete' : 'interrupted');
    return { operationId, outcome: 'accepted', code: 'accepted' };
  }

  return {
    takes: (body: unknown): boolean =>
      fieldSyncBatchSchema
        .parse(body)
        .operations.every(
          (operation) => fieldSyncEnvelopeSchema.parse(operation).kind === JOB_VISIT_OUTCOME_KIND,
        ),
    /** The answer to a batch. `blocked` keeps each „done“ from completing its job. */
    take: (body: unknown, blocked: boolean | 'changed', runsOn: (jobId: string) => boolean) => ({
      results: fieldSyncBatchSchema
        .parse(body)
        .operations.map((operation) => record(operation, blocked, runsOn)),
    }),
    /** The state of a job; `before` until a report changed it. */
    stateOf: (jobId: string, before: string): string => states.get(jobId) ?? before,
    /** Each report it took, in their order, for a flow. */
    taken: (): string[] => [...taken.values()].map(({ outcome }) => outcome),
  };
}
