// Isolated stand-in for `@/lib/ai/approval-actions`: a decision on a WerkFlow
// KI card waits in the write gate until the spec answers it. `null` decides
// the card's changes, `throw` rejects the action's promise, any other answer
// is the action's refusal code.
import type { DecideKiChangesResult } from '@/lib/ai/approval-actions';
import { holdWrite } from './held-write-boundary';

declare global {
  interface Window {
    /** The rows a decision returns, by decision; the spec sets them before it answers. */
    uiContractKiDecided: Partial<
      Record<'approve' | 'deny', Extract<DecideKiChangesResult, { success: true }>['rows']>
    >;
  }
}

window.uiContractKiDecided = {};

export async function decideKiChanges(input: {
  organizationId: string;
  threadId: string;
  approvalIds: string[];
  decision: 'approve' | 'deny';
}): Promise<DecideKiChangesResult> {
  const refusal = await holdWrite('decide-ki-changes', input);
  if (refusal === 'throw') throw new Error('The decision request broke off.');
  if (refusal === 'load_failed') return { success: false, error: 'load_failed', rows: [] };
  if (refusal !== null) throw new Error(`Unknown refusal ${refusal}`);
  return { success: true, rows: window.uiContractKiDecided[input.decision] ?? [] };
}
