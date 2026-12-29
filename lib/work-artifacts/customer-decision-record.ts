import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { isJsonRecord, toJson } from '@/lib/supabase/json';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { z } from '@/lib/zod';
import type { customerDecisionFieldsSchema } from '@werkflow/contracts/customer-decision';
import type { Json } from '@werkflow/database-types';
import { revalidateWorkEvidenceViews } from './revalidate';
import { WORK_ARTIFACT_LEGAL_NOTICE } from '@werkflow/copy/work-artifacts';
import { WORK_ARTIFACT_STATUSES, type WorkArtifactStatus } from './types';

// The one core that records the customer's decision on an Arbeitsnachweis
// revision with the signer and the optional signature, all or nothing: the
// web's Server Action and the phone's `work_artifact.customer_decision`
// operation both call it with an established caller. The organization and the
// actor come from that caller, never from the input.

/** Every database refusal of a decision, by its code; any other failure is `work_artifact_action_failed`. */
const REFUSALS = [
  'invalid_input',
  'work_artifact_not_found',
  'work_artifact_not_authorized',
  'work_artifact_is_voided',
  'work_artifact_stale_version',
  'work_artifact_action_requires_current_revision',
  'work_artifact_customer_action_requires_customer_visibility',
  'work_artifact_customer_decision_recorded',
  'work_artifact_action_idempotency_conflict',
  'attempt_changed',
  'work_artifact_signature_not_reserved',
  'work_artifact_signature_upload_missing',
  'work_artifact_signature_deleted',
] as const;

export type CustomerDecisionRefusal = (typeof REFUSALS)[number] | 'work_artifact_action_failed';

const statusSchema = z.enum(WORK_ARTIFACT_STATUSES);

/**
 * How the caller binds the decision. The web names the artifact version its
 * dialog showed and its own action id. The phone names its operation id: the
 * database claims it and binds the decision to the revision alone, so an
 * office step that changes the artifact but not the revision never refuses
 * what the customer signed.
 */
type DecisionBinding =
  | { via: 'web'; expectedVersion: number; decisionActionId: string }
  | { via: 'operation'; operationId: string };

type CustomerDecisionResult = ActionResult<
  { version: number; status: WorkArtifactStatus; duplicate: boolean; data: Json },
  CustomerDecisionRefusal
>;

function decisionRefusalOf(error: { message?: string }): CustomerDecisionRefusal {
  const known = REFUSALS.find((code) => code === error.message);
  if (known) return known;
  logError('recordCustomerDecision: record failed', error);
  return 'work_artifact_action_failed';
}

export async function recordCustomerDecision(
  context: ActionContext,
  input: z.output<typeof customerDecisionFieldsSchema>,
  binding: DecisionBinding,
): Promise<CustomerDecisionResult> {
  // The server writes the wording the customer saw and how the decision was taken.
  const customerContext = toJson({
    signerName: input.signer.name,
    ...(input.signer.role ? { signerRole: input.signer.role } : {}),
    signerRelationship: input.signer.relationship,
    captureMethod: input.signature ? 'Unterschrift auf dem Gerät' : 'Persönlich vor Ort',
    wordingSnapshot: WORK_ARTIFACT_LEGAL_NOTICE,
  });
  const admin = createSupabaseAdminClient();
  const { data, error } =
    binding.via === 'web'
      ? await admin.rpc(
          'record_work_artifact_customer_decision',
          rpcArgs('record_work_artifact_customer_decision', {
            p_organization_id: context.orgId,
            p_actor_id: context.userId,
            p_artifact_id: input.artifactId,
            p_revision_id: input.revisionId,
            p_expected_version: binding.expectedVersion,
            p_decision_action_id: binding.decisionActionId,
            p_decision: input.decision,
            p_reason: input.reason ?? null,
            p_customer_context: customerContext,
            p_signature_action_id: input.signature?.actionId ?? null,
            p_signature_document_id: input.signature?.documentId ?? null,
          }),
        )
      : await admin.rpc(
          'record_work_artifact_customer_decision_operation',
          rpcArgs('record_work_artifact_customer_decision_operation', {
            p_organization_id: context.orgId,
            p_actor_id: context.userId,
            p_operation_id: binding.operationId,
            p_artifact_id: input.artifactId,
            p_revision_id: input.revisionId,
            p_decision: input.decision,
            p_reason: input.reason ?? null,
            p_customer_context: customerContext,
            p_signature_action_id: input.signature?.actionId ?? null,
            p_signature_document_id: input.signature?.documentId ?? null,
          }),
        );
  if (error) return { success: false, error: decisionRefusalOf(error) };
  const status = isJsonRecord(data) ? statusSchema.safeParse(data.status) : null;
  if (!isJsonRecord(data) || !status?.success)
    return { success: false, error: 'work_artifact_action_failed' };
  revalidateWorkEvidenceViews();
  return {
    success: true,
    version: Number(data.version),
    status: status.data,
    duplicate: data.duplicate === true,
    data,
  };
}
