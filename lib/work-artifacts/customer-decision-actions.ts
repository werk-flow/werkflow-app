'use server';

import { authenticateAndAuthorize } from '@/lib/jobs/auth';
import { z } from '@/lib/zod';
import { recordCustomerDecision } from './customer-decision-record';
import { mapArtifactError } from './errors';
import type { WorkArtifactMutationResult } from './types';
import { workArtifactCustomerDecisionSchema } from './validation';

/**
 * Records the customer's decision on the current revision and, when the
 * customer signed, the signature in one database call. The function takes the
 * organization and the actor from the session, refuses an artifact outside
 * the caller's organization or assigned work, an internal revision and a
 * revision that already holds a decision or a signature
 * (`work_artifact_customer_decision_recorded`).
 */
export async function recordWorkArtifactCustomerDecision(
  rawInput: z.input<typeof workArtifactCustomerDecisionSchema>,
): Promise<WorkArtifactMutationResult> {
  const parsed = workArtifactCustomerDecisionSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return auth;
  const result = await recordCustomerDecision(auth.context, input, {
    via: 'web',
    expectedVersion: input.expectedVersion,
    decisionActionId: input.decisionActionId,
  });
  if (!result.success) return { success: false, error: mapArtifactError({ message: result.error }) };
  return {
    success: true,
    artifactId: input.artifactId,
    version: result.version,
    status: result.status,
    data: result.data,
  };
}
