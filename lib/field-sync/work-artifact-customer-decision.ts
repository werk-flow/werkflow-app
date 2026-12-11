import 'server-only';

import type { ActionContext } from '@/lib/org/action-context';
import {
  recordCustomerDecision,
  type CustomerDecisionRefusal,
} from '@/lib/work-artifacts/customer-decision-record';
import { customerDecisionPayloadSchema } from '@werkflow/contracts/customer-decision';
import { FORBIDDEN, INVALID, UNAVAILABLE, type FieldSyncVerdict } from '@werkflow/contracts/outcomes';

// The `work_artifact.customer_decision` operation of field sync v1: the
// customer's decision, the signer and the optional signature, taken on site
// on the exact Arbeitsnachweis revision the customer saw, recorded once
// through the same core as the web's `recordWorkArtifactCustomerDecision`
// (decision record 0010). The envelope's operation id is the decision's id
// and the database claims it, so a resend records nothing twice. The
// signature is the person's upload reserved for that revision and registered
// with `document.register` before. "Kunde nicht angetroffen" and "Kunde lehnt
// ab" are no decision on a revision; they belong to the visit outcome.

const OFFICE_CHANGED: FieldSyncVerdict = { outcome: 'conflict', code: 'office_changed' };

/** Every refusal of the core, with its outcome. TypeScript fails on an unmapped code. */
const REFUSAL_VERDICTS: Record<CustomerDecisionRefusal, FieldSyncVerdict> = {
  invalid_input: INVALID,
  // A foreign or unknown Arbeitsnachweis or revision, work the caller is not on, an internal
  // revision, and a signature that is not the caller's upload for this revision: no answer tells which.
  work_artifact_not_found: FORBIDDEN,
  work_artifact_not_authorized: FORBIDDEN,
  work_artifact_customer_action_requires_customer_visibility: FORBIDDEN,
  work_artifact_signature_not_reserved: FORBIDDEN,
  // The office voided the Arbeitsnachweis, wrote a later revision or deleted the signature:
  // the customer signed content that is no longer current, and nothing is attached to other content.
  work_artifact_is_voided: OFFICE_CHANGED,
  work_artifact_action_requires_current_revision: OFFICE_CHANGED,
  work_artifact_signature_deleted: OFFICE_CHANGED,
  // The revision holds a decision already, from the web or another phone.
  work_artifact_customer_decision_recorded: { outcome: 'conflict', code: 'version_conflict' },
  work_artifact_action_idempotency_conflict: { outcome: 'rejected', code: 'idempotency_conflict' },
  attempt_changed: { outcome: 'rejected', code: 'idempotency_conflict' },
  // The signature is not registered yet: the device registers it, then sends again.
  work_artifact_signature_upload_missing: { outcome: 'retry', code: 'upload_missing' },
  // The database binds the version it locked; a mismatch is a failure to retry.
  work_artifact_stale_version: UNAVAILABLE,
  work_artifact_action_failed: UNAVAILABLE,
};

/** Records one `work_artifact.customer_decision` operation for a caller whose membership in the organization is established. */
export async function replayWorkArtifactCustomerDecision(
  context: ActionContext,
  operation: { operationId: string; payload: unknown },
): Promise<FieldSyncVerdict> {
  const parsed = customerDecisionPayloadSchema.safeParse(operation.payload);
  if (!parsed.success) return INVALID;
  const { recorderId, ...decision } = parsed.data;
  if (decision.signature?.actionId.toLowerCase() === operation.operationId.toLowerCase()) return INVALID;
  // A coworker who signed in on the same phone never sends the decision as theirs: it waits,
  // pending, for the person who took it.
  if (recorderId.toLowerCase() !== context.userId.toLowerCase())
    return { outcome: 'retry', code: 'unauthenticated' };
  const result = await recordCustomerDecision(context, decision, {
    via: 'operation',
    operationId: operation.operationId,
  });
  if (!result.success) return REFUSAL_VERDICTS[result.error];
  return result.duplicate
    ? { outcome: 'replayed', code: 'replayed' }
    : { outcome: 'accepted', code: 'accepted' };
}
