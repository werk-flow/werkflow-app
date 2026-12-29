import { WORK_ARTIFACT_CUSTOMER_DECISION_KIND } from '@werkflow/contracts/customer-decision';
import {
  DOCUMENT_REGISTER_KIND,
  FIELD_SYNC_OPERATIONS_PATH,
  JOB_VISIT_OUTCOME_KIND,
  WORK_ARTIFACT_DRAFT_KIND,
} from '@werkflow/contracts/operations';
import { WORK_ARTIFACT_DRAFT_REFERENCES } from '@werkflow/contracts/work-artifact-types';
import { z } from '@werkflow/contracts/zod';
import type { createFieldSyncClient } from '@/api/field-sync-client';
import type {
  AnswerRule,
  OperationAnswer,
  OperationStore,
  OperationVerdict,
  StoredOperation,
} from '@/operations/operation-store';
import { canCompare } from '@/customer-decisions/rules';
import { createPasses } from '@/operations/passes';
import type { AppSession, Binding } from '@/session/session';
import type { Owner } from '@/store/day-store';

const answerSchema = z.object({
  results: z
    .array(
      z.object({
        operationId: z.string().nullable(),
        outcome: z.string(),
        code: z.string(),
        // A name this version does not know leaves the draft whole.
        reference: z.enum(WORK_ARTIFACT_DRAFT_REFERENCES).optional().catch(undefined),
        gates: z.array(z.string()).optional().catch(undefined),
      }),
    )
    .length(1),
});

/**
 * What a verdict means (decision 0010, "Outcome classes"). An outcome this app does not know needs the
 * person, so a newer server never makes the app drop work. Behind a 5xx it is a fault that passes.
 */
export function answerOf(
  { outcome, code, reference, gates }: OperationVerdict,
  status: number,
): OperationAnswer {
  const verdict = { outcome, code, reference, gates };
  // Only an individual operation result can establish success. A whole-request refusal never can.
  if (status === 200 && code === outcome && (outcome === 'accepted' || outcome === 'replayed'))
    return { ...verdict, means: 'done' };
  // Another organization answers now: the operation waits for its own.
  const retry =
    outcome === 'retry' &&
    ['unavailable', 'unauthenticated', 'upload_missing', 'update_required'].includes(code);
  const wait = status >= 500 || retry || code === 'organization_mismatch';
  return { ...verdict, means: wait ? 'waiting' : 'refused' };
}

/** One envelope and its own verdict. A decision keeps the operation in its evidence row. */
export async function postOperation(
  client: Pick<ReturnType<typeof createFieldSyncClient>, 'request'>,
  binding: Binding,
  owner: Owner,
  operation: Omit<StoredOperation, 'state'>,
  mayDispatch?: () => Promise<boolean>,
): Promise<OperationAnswer | 'stop' | 'skip'> {
  const { operationId, kind, capturedAt, payload } = operation;
  const envelope = {
    operationId,
    kind,
    capturedAt,
    sentAt: new Date().toISOString(),
    organizationId: owner.organizationId,
    actorUserId: owner.userId,
    payload,
  };
  const answer = await client.request(
    binding,
    {
      path: FIELD_SYNC_OPERATIONS_PATH,
      onlyOpen: true,
      ...(mayDispatch && { mayDispatch }),
      method: 'POST',
      body: JSON.stringify({ operations: [envelope] }),
    },
    answerSchema,
  );
  if (answer.kind === 'failed') return 'skip';
  // A refusal of the person says nothing about the operation. The client has asked who they are now.
  if (answer.kind !== 'ok' && answer.kind !== 'refused') return 'stop';
  if (answer.kind === 'refused' && answer.verdict.code === 'forbidden') return 'stop';
  // Only an individual receipt can authorize settling a report or discarding its signature.
  if (
    answer.kind === 'refused' &&
    canCompare(answer.verdict.code) &&
    (kind === WORK_ARTIFACT_DRAFT_KIND ||
      kind === DOCUMENT_REGISTER_KIND ||
      kind === WORK_ARTIFACT_CUSTOMER_DECISION_KIND)
  )
    return 'skip';
  const [verdict] = answer.kind === 'ok' ? answer.value.results : [{ operationId, ...answer.verdict }];
  if (verdict?.operationId?.toLowerCase() !== operationId.toLowerCase()) return 'skip';
  return answerOf(verdict, answer.kind === 'ok' ? 200 : answer.status);
}

/**
 * The way of every operation that is not time to the server (decision 0010). Each goes alone and none
 * waits for another, so a refused one holds nothing back. An operation that names a photo is only put
 * into the box once that photo is registered.
 */
export function createOperations({
  session,
  client,
  store,
  rules,
  onSettled,
}: {
  session: AppSession;
  client: Pick<ReturnType<typeof createFieldSyncClient>, 'request' | 'checkAccess'>;
  store: OperationStore;
  /** By kind. Without one, a done operation goes and every other one stays. */
  rules: Readonly<Record<string, AnswerRule>>;
  /** Only after the answer or its recovery has committed. */
  onSettled: (operation: StoredOperation, answer: OperationAnswer) => void;
}) {
  /** Sends one operation. Answers whether the next one may still get through. */
  async function sendOne(binding: Binding, owner: Owner, operation: StoredOperation): Promise<boolean> {
    const { kind } = operation;
    const guarded =
      kind === JOB_VISIT_OUTCOME_KIND || kind === WORK_ARTIFACT_DRAFT_KIND || kind === DOCUMENT_REGISTER_KIND;
    const settled = await postOperation(
      client,
      binding,
      owner,
      operation,
      guarded ? () => store.maySend(owner, operation) : undefined,
    );
    if (typeof settled === 'string') return settled === 'skip';
    await store.settle(owner, operation, settled, rules[kind], () => {
      if (settled.means !== 'waiting' && session.isLive(binding)) onSettled(operation, settled);
    });
    if (settled.code !== 'unauthenticated' && settled.code !== 'organization_mismatch') return true;
    // The server took the session for somebody else's, or its organization is another one by now.
    void client.checkAccess();
    return false;
  }

  return {
    send: createPasses(session, async (binding, owner) => {
      for (const operation of await store.read(owner))
        if (
          operation.state === 'waiting' &&
          (await store.maySend(owner, operation)) &&
          !(await sendOne(binding, owner, operation))
        )
          return;
    }),
  };
}
