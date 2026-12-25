import type { ActionResult } from '@/lib/action-result';
import type { SaveBillingStepInput } from '@/lib/orders/billing-types';
import { holdWrite } from './held-write-boundary';

/** The id of a step the spec accepted, which the fixture's refreshed review shows. */
export const savedStepId = (number: number) => `95500000-0000-4000-8000-00000000042${number}`;
/** Per attempt key the step it saved, as billing_steps holds it. */
const savedSteps = new Map<string, { stepId: string; number: number }>();

// The review's save waits at the write gate; the spec accepts it, refuses it with a code, or with
// `answer_lost` lets it commit and loses the answer. As save_billing_step does, a key that saved a step
// answers it whatever the press holds, and only a new step names its signal.
export async function saveBillingStep(
  input: SaveBillingStepInput,
): Promise<ActionResult<{ stepId: string; number: number; signalId?: string }>> {
  const refusal = await holdWrite('saveBillingStep', input);
  const lost = refusal === 'answer_lost';
  if (refusal !== null && !lost) return { success: false, error: refusal };
  const earlier = savedSteps.get(input.attemptKey);
  if (earlier) return { success: true, ...earlier };
  const number = input.expectedSteps + 1;
  const step = { stepId: savedStepId(number), number };
  savedSteps.set(input.attemptKey, step);
  if (lost) throw new Error('The connection broke before the answer.');
  return { success: true, ...step, signalId: '95500000-0000-4000-8000-000000000991' };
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
