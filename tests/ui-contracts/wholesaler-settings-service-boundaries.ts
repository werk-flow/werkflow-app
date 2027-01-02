// Isolated stand-in for `@/lib/wholesaler-access/connection-actions`: each write waits in the write gate
// until the spec accepts it or refuses it with a code.
import type { ActionResult } from '@/lib/action-result';
import { holdWrite } from './held-write-boundary';

const held = async (kind: string, input: unknown): Promise<ActionResult> => {
  const refusal = await holdWrite(kind, input);
  return refusal ? { success: false, error: refusal } : { success: true };
};

export const saveWholesalerConnection = (input: unknown) => held('save', input);
export const removeWholesalerConnection = (input: unknown) => held('remove', input);
