import type { ActionResult } from '@/lib/action-result';
import type { SaveBillingStepInput } from '@/lib/orders/billing-types';
import { holdWrite } from './held-write-boundary';

// The review's save waits at the write gate; the spec accepts it or refuses it with a code.
export async function saveBillingStep(
  input: SaveBillingStepInput,
): Promise<ActionResult<{ stepId: string; number: number }>> {
  const refusal = await holdWrite('saveBillingStep', input);
  if (refusal !== null) return { success: false, error: refusal };
  return { success: true, stepId: '95500000-0000-4000-8000-000000000402', number: input.expectedSteps + 1 };
}

// „Alles Offene abrechnen“ saves its step at the write gate too.
export async function saveRemainingBillingStep(input: {
  work: { targetType: string; targetId: string };
  attemptKey: string;
}): Promise<ActionResult<{ stepId: string; number: number }>> {
  const refusal = await holdWrite('saveRemainingBillingStep', input);
  if (refusal !== null) return { success: false, error: refusal };
  return { success: true, stepId: '95600000-0000-4000-8000-000000000402', number: 2 };
}
