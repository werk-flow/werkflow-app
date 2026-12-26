import { holdWrite } from './held-write-boundary';

async function write(kind: string, input: unknown) {
  const error = await holdWrite(kind, input);
  return error ? { success: false, error } : { success: true };
}
export const recordOpenItemPayment = (input: unknown) => write('payment', input);
export const setOffCredit = (input: unknown) => write('offset', input);
export async function listSetOffInvoices() {
  const invoices = window.uiContractOpenItems.suppliers
    .filter((item) => item.number?.startsWith('NL-'))
    .map((item) => ({
      supplier_invoice_id: item.id,
      invoice_number: item.number,
      due_date: item.dueDate,
      open_cents: item.openCents,
    }));
  return { success: true, invoices };
}
