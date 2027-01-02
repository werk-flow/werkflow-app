// Isolated stand-in for `@/lib/invoices/actions`: the job, project, customer
// and Servicefall pages offer „Rechnung erstellen“, whose dialog downloads on
// intent. A draft's save and deletion wait for the spec's answer; a created draft opens through the router.
import type { SaveInvoiceDraftInput } from '@/lib/invoices/action-schemas';
import { holdWrite, unexpectedWrite } from './held-write-boundary';

export async function createInvoice(input: unknown) {
  const error = await holdWrite('createInvoice', input);
  return error
    ? { success: false as const, error }
    : { success: true as const, invoiceId: '96000000-0000-4000-8000-000000000104' };
}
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
