// Isolated stand-in for `@/lib/invoices/actions`: the job, project, customer
// and Servicefall pages offer „Rechnung erstellen“, whose dialog downloads on
// intent, and a draft's save waits for the spec's answer. No contract creates or deletes an invoice.
import { holdWrite, unexpectedWrite } from './held-write-boundary';

export const createInvoice = unexpectedWrite;
export async function saveInvoiceDraft(input: { expectedVersion: number }) {
  const refusal = await holdWrite('saveInvoiceDraft', input);
  return refusal
    ? { success: false as const, error: refusal }
    : { success: true as const, version: input.expectedVersion + 1 };
}
export const deleteInvoiceDraft = unexpectedWrite;
export const setPrepaymentSkonto = unexpectedWrite;
