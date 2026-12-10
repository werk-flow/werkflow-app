import 'server-only';

import {
  DOCUMENT_REGISTER_KIND,
  MATERIAL_BOOKING_KIND,
  TIME_CORRECTION_REQUEST_KIND,
  TIME_TRANSITION_KIND,
  WORK_ARTIFACT_CUSTOMER_DECISION_KIND,
  WORK_ARTIFACT_DRAFT_KIND,
  fieldSyncEnvelopeSchema,
} from '@werkflow/contracts/operations';
import { INVALID, UNAVAILABLE } from '@werkflow/contracts/outcomes';
import { z } from '@/lib/zod';
import { uuidSchema } from '@/lib/validation/uuid';
import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import { replayDocumentRegister } from './document-register';
import { replayMaterialBooking } from './material-booking';
import { replayTimeCorrectionRequest } from './time-correction-request';
import { replayTimeTransition, type TimeTransitionVerdict } from './time-transition';
import { replayWorkArtifactCustomerDecision } from './work-artifact-customer-decision';
import { replayWorkArtifactDraft } from './work-artifact-draft';

// A batch of field sync v1 operations in the envelope of decision record 0010.
// Operations run in the order the device sent them, each as a fresh request:
// the caller's active organization and role come from the current
// memberships, and object permission, lifecycle and closed periods are
// established now, never taken from the device. An envelope's organization is
// a hint: one that differs from the caller's is refused, never switched to.

export type FieldSyncOperationResult = TimeTransitionVerdict & { operationId: string | null };

function operationIdOf(value: unknown): string | null {
  const parsed = z.object({ operationId: uuidSchema }).safeParse(value);
  return parsed.success ? parsed.data.operationId : null;
}

async function runOperation(context: ActionContext, raw: unknown): Promise<TimeTransitionVerdict> {
  const parsed = fieldSyncEnvelopeSchema.safeParse(raw);
  if (!parsed.success) return INVALID;
  const envelope = parsed.data;
  // v1 names these kinds; any other is refused, never guessed.
  if (
    envelope.kind !== TIME_TRANSITION_KIND &&
    envelope.kind !== WORK_ARTIFACT_DRAFT_KIND &&
    envelope.kind !== DOCUMENT_REGISTER_KIND &&
    envelope.kind !== WORK_ARTIFACT_CUSTOMER_DECISION_KIND &&
    envelope.kind !== MATERIAL_BOOKING_KIND &&
    envelope.kind !== TIME_CORRECTION_REQUEST_KIND
  )
    return INVALID;
  if (envelope.organizationId !== context.orgId)
    return { outcome: 'rejected', code: 'organization_mismatch' };
  if (
    envelope.actorUserId !== undefined &&
    envelope.actorUserId.toLowerCase() !== context.userId.toLowerCase()
  )
    return { outcome: 'retry', code: 'unauthenticated' };
  if (envelope.kind === WORK_ARTIFACT_DRAFT_KIND) return replayWorkArtifactDraft(context, envelope);
  if (envelope.kind === DOCUMENT_REGISTER_KIND) return replayDocumentRegister(context, envelope);
  if (envelope.kind === WORK_ARTIFACT_CUSTOMER_DECISION_KIND)
    return replayWorkArtifactCustomerDecision(context, envelope);
  if (envelope.kind === MATERIAL_BOOKING_KIND) return replayMaterialBooking(context, envelope);
  if (envelope.kind === TIME_CORRECTION_REQUEST_KIND) return replayTimeCorrectionRequest(context, envelope);
  return replayTimeTransition(
    { userId: context.userId, organizationId: context.orgId },
    {
      operationId: envelope.operationId,
      payload: envelope.payload,
      capture: { capturedAt: envelope.capturedAt, sentAt: envelope.sentAt },
    },
  );
}

/**
 * The result of each operation, in the sent order. After the first `retry`
 * the rest are not attempted and answer `retry` too: a later operation of the
 * same clock depends on the earlier one, so it waits for it, and a report
 * draft waits with it.
 */
export async function runFieldSyncOperations(
  context: ActionContext,
  operations: readonly unknown[],
): Promise<FieldSyncOperationResult[]> {
  const results: FieldSyncOperationResult[] = [];
  let halted = false;
  for (const raw of operations) {
    let verdict: TimeTransitionVerdict = UNAVAILABLE;
    if (!halted) {
      try {
        verdict = await runOperation(context, raw);
      } catch (error) {
        // The device keeps the operation pending and sends it again.
        logError('runFieldSyncOperations: operation failed', error);
        verdict = UNAVAILABLE;
      }
    }
    halted ||= verdict.outcome === 'retry';
    results.push({ operationId: operationIdOf(raw), ...verdict });
  }
  return results;
}
