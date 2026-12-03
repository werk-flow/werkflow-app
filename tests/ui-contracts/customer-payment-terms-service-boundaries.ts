import type { ActionResult } from '@/lib/action-result';
import type { SaveCustomerPaymentTermsInput } from '@/lib/invoices/customer-payment-terms';
import { holdWrite } from './held-write-boundary';

// The section's save waits at the write gate. The spec accepts it, or refuses it with a code.
export async function saveCustomerPaymentTerms(
  input: SaveCustomerPaymentTermsInput,
): Promise<ActionResult<{ version: number; clientId: string; updatedAt: string }>> {
  const refusal = await holdWrite('saveCustomerPaymentTerms', input);
  if (refusal !== null) return { success: false, error: refusal };
  return {
    success: true,
    version: 2,
    clientId: input.clientId,
    updatedAt: '2026-12-03T08:00:00.000000+00:00',
  };
}
