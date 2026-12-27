// `@/lib/on-call/actions` for the Bereitschaft week and its dialogs.
import type { ActionResult } from '@/lib/action-result';
import { holdWrite } from './held-write-boundary';

function heldSave(kind: string) {
  return async (input: unknown): Promise<ActionResult> => {
    const refusal = await holdWrite(kind, input);
    if (refusal === 'lost_answer') throw new TypeError('Failed to fetch');
    return refusal ? { success: false, error: refusal } : { success: true };
  };
}

export const planOnCallShift = heldSave('plan-on-call-shift');
export const changeOnCallShift = heldSave('change-on-call-shift');
export const handOverOnCallShift = heldSave('hand-over-on-call-shift');
export const endOnCallShift = heldSave('end-on-call-shift');
