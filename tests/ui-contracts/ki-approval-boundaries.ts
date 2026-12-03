// Isolated stand-in for `@/lib/ai/approval-actions`: a decision on a WerkFlow
// KI card waits in the write gate until the spec answers it, or until it
// answers that chat's decision by thread id when two chats decide at once
// (`uiContractKiHeld`). `null` decides
// the card's changes, `throw` rejects the action's promise, `load_failed`
// refuses with no rows and `card_changed` with the rows the spec set.
import type { DecideKiChangesResult } from '@/lib/ai/approval-actions';

declare global {
  interface Window {
    /** The rows a decision returns, by decision; the spec sets them before it answers. */
    uiContractKiDecided: Partial<
      Record<'approve' | 'deny', Extract<DecideKiChangesResult, { success: true }>['rows']>
    >;
    /** Answers the open decision of each chat by thread id, while several wait at once. */
    uiContractKiHeld: Record<string, (refusal: string | null) => void>;
  }
}

window.uiContractKiDecided = {};
window.uiContractKiHeld = {};

/**
 * Holds the decision in the shared write gate, as `holdWrite` does, and under its chat's id:
 * the gate answers the latest decision, the chat's entry its own.
 */
async function holdDecision(input: { threadId: string }): Promise<string | null> {
  const gate = window.uiContractWrites;
  gate.calls.push({ kind: 'decide-ki-changes', input });
  let answer: ((refusal: string | null) => void) | null = null;
  const refusal = await new Promise<string | null>((resolve) => {
    answer = resolve;
    gate.answer = resolve;
    window.uiContractKiHeld[input.threadId] = resolve;
  });
  if (gate.answer === answer) gate.answer = null;
  delete window.uiContractKiHeld[input.threadId];
  return refusal;
}

export async function decideKiChanges(input: {
  organizationId: string;
  threadId: string;
  approvalIds: string[];
  decision: 'approve' | 'deny';
}): Promise<DecideKiChangesResult> {
  const refusal = await holdDecision(input);
  if (refusal === 'throw') throw new Error('The decision request broke off.');
  if (refusal === 'load_failed') return { success: false, error: 'load_failed', rows: [] };
  // A refusal that carries the card as it reads afterwards, as the real action's does.
  if (refusal === 'card_changed')
    return { success: false, error: 'card_changed', rows: window.uiContractKiDecided[input.decision] ?? [] };
  if (refusal !== null) throw new Error(`Unknown refusal ${refusal}`);
  return { success: true, rows: window.uiContractKiDecided[input.decision] ?? [] };
}
