// Isolated stand-in for `@/lib/invoices/actions`: the job, project, customer
// and Servicefall pages offer „Rechnung erstellen“, whose dialog downloads on
// intent. A draft's save and deletion wait for the spec's answer; no contract creates an invoice.
import type { SaveInvoiceDraftInput } from '@/lib/invoices/action-schemas';
import { holdWrite, unexpectedWrite } from './held-write-boundary';

export const createInvoice = unexpectedWrite;
export const setPrepaymentSkonto = unexpectedWrite;

export async function deleteInvoiceDraft(input: { invoiceId: string; expectedVersion: number }) {
  const refusal = await holdWrite('deleteInvoiceDraft', input);
  return refusal ? { success: false as const, error: refusal } : { success: true as const };
}

export async function saveInvoiceDraft(input: SaveInvoiceDraftInput) {
  const refusal = await holdWrite('saveInvoiceDraft', input);
  return refusal
    ? { success: false as const, error: refusal }
    : { success: true as const, version: input.expectedVersion + 1 };
}
