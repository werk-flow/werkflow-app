// Isolated stand-in for `@/lib/invoices/actions`: the job, project, customer
// and Servicefall pages offer „Rechnung erstellen“, whose dialog downloads on
// intent. A draft's save waits for the spec's answer; no contract creates or deletes an invoice.
import type { SaveInvoiceDraftInput } from '@/lib/invoices/action-schemas';
import { holdWrite, unexpectedWrite } from './held-write-boundary';

export const createInvoice = unexpectedWrite;
export const deleteInvoiceDraft = unexpectedWrite;
export const setPrepaymentSkonto = unexpectedWrite;

export async function saveInvoiceDraft(input: SaveInvoiceDraftInput) {
  const refusal = await holdWrite('saveInvoiceDraft', input);
  return refusal
    ? { success: false as const, error: refusal }
    : { success: true as const, version: input.expectedVersion + 1 };
}
