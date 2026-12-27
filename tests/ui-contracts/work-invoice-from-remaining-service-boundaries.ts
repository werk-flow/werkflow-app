import type { ActionResult } from '@/lib/action-result';
import { holdWrite } from './held-write-boundary';

// Isolated stand-ins for „Alles Offene abrechnen“: E2c's draft of the saved
// step waits at the write gate, and the opened draft is a recorded navigation.

let nextInvoice = 501;

export async function createInvoiceDraftFromStep(input: {
  stepId: string;
  kind: string;
  attemptKey: string;
}): Promise<ActionResult<{ invoiceId: string }>> {
  const refusal = await holdWrite('createInvoiceDraftFromStep', input);
  // `lost`: the answer never arrives, as when the connection drops.
  if (refusal === 'lost') throw new Error('The answer was lost.');
  if (refusal !== null) return { success: false, error: refusal };
  return { success: true, invoiceId: `95600000-0000-4000-8000-000000000${nextInvoice++}` };
}

export function useRouter(): { push: (path: string) => void } {
  return { push: (path) => window.uiContractServices.navigation.push(path) };
}
