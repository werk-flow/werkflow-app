import 'server-only';

import {
  DOCUMENT_REGISTER_KIND,
  JOB_VISIT_OUTCOME_KIND,
  MATERIAL_BOOKING_KIND,
  TIME_CORRECTION_REQUEST_KIND,
  TIME_TRANSITION_KIND,
  WORK_ARTIFACT_DRAFT_KIND,
  fieldSyncEnvelopeSchema,
} from '@werkflow/contracts/operations';
import { WORK_ARTIFACT_CUSTOMER_DECISION_KIND } from '@werkflow/contracts/customer-decision';
import { INVALID, UNAVAILABLE } from '@werkflow/contracts/outcomes';
import { z } from '@/lib/zod';
import { uuidSchema } from '@/lib/validation/uuid';
import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import { replayDocumentRegister } from './document-register';
import { replayMaterialBooking } from './material-booking';
import { replayTimeCorrectionRequest } from './time-correction-request';
import { replayTimeTransition, type TimeTransitionVerdict } from './time-transition';
import { replayVisitOutcome, type VisitOutcomeVerdict } from './visit-outcome';
import { replayWorkArtifactCustomerDecision } from './work-artifact-customer-decision';
import { replayWorkArtifactDraft, type WorkArtifactDraftVerdict } from './work-artifact-draft';
import { recordFieldSyncVerdicts, type FieldSyncAnsweredOperation } from './refusals';

// A batch of field sync v1 operations in the envelope of decision record 0010.
// Operations run in the order the device sent them, each as a fresh request:
// the caller's active organization and role come from the current
// memberships, and object permission, lifecycle and closed periods are
// established now, never taken from the device. An envelope's organization is
// a hint: one that differs from the caller's is refused, never switched to.

type OperationVerdict = TimeTransitionVerdict | VisitOutcomeVerdict | WorkArtifactDraftVerdict;

export type FieldSyncOperationResult = OperationVerdict & { operationId: string | null };

function operationIdOf(value: unknown): string | null {
  const parsed = z.object({ operationId: uuidSchema }).safeParse(value);
  return parsed.success ? parsed.data.operationId : null;
}

/** The kinds v1 names. */
const KINDS = [
  TIME_TRANSITION_KIND,
  WORK_ARTIFACT_DRAFT_KIND,
  DOCUMENT_REGISTER_KIND,
  WORK_ARTIFACT_CUSTOMER_DECISION_KIND,
  MATERIAL_BOOKING_KIND,
  TIME_CORRECTION_REQUEST_KIND,
  JOB_VISIT_OUTCOME_KIND,
] as const;
export type FieldSyncKind = (typeof KINDS)[number];
const NAMED_KINDS: ReadonlySet<string> = new Set(KINDS);

/** The verdict, and the envelope once it named a v1 kind of the caller's organization. */
type RanOperation = {
  verdict: OperationVerdict;
  envelope: FieldSyncAnsweredOperation['envelope'] | null;
};

async function runOperation(context: ActionContext, raw: unknown): Promise<RanOperation> {
  const parsed = fieldSyncEnvelopeSchema.safeParse(raw);
  if (!parsed.success) return { verdict: INVALID, envelope: null };
  const envelope = parsed.data;
  return {
    verdict: await runEnvelope(context, envelope),
    envelope: envelopeOfOrganization(context, envelope),
  };
}

/** An envelope of a named kind and the caller's organization: a refusal of it is the organization's record. */
function envelopeOfOrganization(
  context: ActionContext,
  envelope: FieldSyncAnsweredOperation['envelope'],
): FieldSyncAnsweredOperation['envelope'] | null {
  return NAMED_KINDS.has(envelope.kind) && envelope.organizationId === context.orgId ? envelope : null;
}

async function runEnvelope(
  context: ActionContext,
  envelope: FieldSyncAnsweredOperation['envelope'],
): Promise<OperationVerdict> {
  // v1 names these kinds; any other is refused, never guessed.
  if (!NAMED_KINDS.has(envelope.kind)) return INVALID;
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
  if (envelope.kind === JOB_VISIT_OUTCOME_KIND) return replayVisitOutcome(context, envelope);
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
  const answered: FieldSyncAnsweredOperation[] = [];
  let halted = false;
  for (const raw of operations) {
    let verdict: OperationVerdict = UNAVAILABLE;
    if (!halted) {
      try {
        const ran = await runOperation(context, raw);
        verdict = ran.verdict;
        if (ran.envelope) answered.push({ envelope: ran.envelope, verdict });
      } catch (error) {
        // The device keeps the operation pending and sends it again.
        logError('runFieldSyncOperations: operation failed', error);
        verdict = UNAVAILABLE;
      }
    }
    halted ||= verdict.outcome === 'retry';
    results.push({ operationId: operationIdOf(raw), ...verdict });
  }
  // An organization-mismatched or unnamed operation is no record of this organization.
  await recordFieldSyncVerdicts(context, answered);
  return results;
}
