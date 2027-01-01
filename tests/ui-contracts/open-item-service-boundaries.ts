import { holdWrite } from './held-write-boundary';

declare global {
  interface Window {
    offsetCount?: number;
    holdChoices?: boolean;
    /** The amounts the database has by the time it refuses a payment as outdated. */
    changedBalance?: Record<'openCents' | 'creditCents' | 'reducibleCents' | 'skontoCents', number>;
    /** What is left on the credit and on the chosen invoice by the time a set-off is refused as outdated. */
    changedAmounts?: Record<'creditCents' | 'openCents', number>;
    /** What a balance read holds instead of the entry each write returns, untouched. */
    entryRead?: 'unrelated' | 'reversed' | undefined;
    paymentMode?:
      | 'loading'
      | 'failed'
      | 'credit'
      | 'refund'
      | 'refunded'
      | 'partial'
      | 'paid'
      | 'offset'
      | 'offset-undone'
      | 'open';
  }
}

export async function recordOpenItemPayment(input: unknown) {
  const error = await holdWrite('payment', input);
  if (error === 'answer_lost') throw new Error('Response lost');
  if (error === 'open_amount_changed' && window.changedBalance)
    return { success: false, error, balance: window.changedBalance };
  return error
    ? { success: false, error }
    : { success: true, entryId: '40000000-0000-4000-8000-000000000002' };
}

export async function reverseInvoicePayment(input: unknown) {
  const error = await holdWrite('reverse', input);
  if (error === 'answer_lost') throw new Error('Response lost');
  return error
    ? { success: false, error }
    : { success: true, entryId: '40000000-0000-4000-8000-000000000002' };
}

export async function setOffCredit(input: unknown) {
  const error = await holdWrite('offset', input);
  if (error === 'answer_lost') throw new Error('Response lost');
  if (error === 'open_amount_changed' && window.changedAmounts)
    return { success: false, error, amounts: window.changedAmounts };
  return error
    ? { success: false, error }
    : { success: true, entryId: '40000000-0000-4000-8000-000000000002' };
}

export async function listSetOffInvoices() {
  if (window.holdChoices)
    await new Promise((resolve) => window.addEventListener('choices-ready', resolve, { once: true }));
  if (window.offsetCount === -1) return { success: false, error: 'load_failed' };
  const invoices = Array.from({ length: window.offsetCount ?? 2 }, (_, index) => ({
    supplier_invoice_id: '40000000-0000-4000-8000-00000000000' + (index + 2),
    invoice_number: index ? 'NL-' + (204517 + index) : 'NL-204377',
    due_date: index ? '2027-01-17' : '2026-12-31',
    open_cents: index === 2 ? 10000 : index ? 148750 : 68400,
  }));
  return { success: true, invoices };
}
