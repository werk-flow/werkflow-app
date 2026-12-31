import type { InvoiceRecord } from '@/lib/incoming-invoices/record-schema';
import type { CreditRead } from '@/lib/incoming-invoices/credit-reads';
import type { CreditIntent } from '@/lib/incoming-invoices/credit-actions';
import { holdWrite } from './held-write-boundary';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';

declare global {
  interface Window {
    unknownCredit?: boolean;
    changedCredit?: boolean;
    deferCredit?: boolean;
    /** Answers the held read of the approved notes. Set before the picker opens to hold it. */
    answerNotes?: () => void;
    /** What the assigned credits set off against the invoice, for the payment fixture's balance. */
    creditSetOff?: number;
    creditMode?:
      | 'full'
      | 'partial'
      | 'paid'
      | 'many'
      | 'failed'
      | 'loading'
      | 'one'
      | 'two'
      | 'closed'
      | 'part_received'
      | 'part_closed'
      | 'assigned'
      | 'assigned_failed'
      | 'released'
      | 'owed';
  }
}
const item = {
  supplier_invoice_id: 'invoice',
  invoice_number: 'NL-204518',
  actor_name: 'Kim Muster',
  reason: 'Rohr nicht geliefert',
  open_cents: 14637,
  recorded_at: '2026-12-28T10:00:00Z',
};
export function creditSnapshot(invoice: InvoiceRecord): {
  credits?: CreditRead;
  canReopen?: Promise<boolean>;
} {
  const mode = window.creditMode;
  if (!mode) return invoice.state === 'approved' ? { canReopen: Promise.resolve(true) } : {};
  if (mode === 'loading') return { credits: new Promise(() => {}) };
  if (mode === 'failed') return { credits: Promise.resolve(null) };
  if (mode === 'owed') {
    if (invoice.values) invoice.values = { ...invoice.values, kind: 'credit_note', gross_cents: -14637 };
    return {};
  }
  if (mode === 'assigned' || mode === 'assigned_failed' || mode === 'released') {
    invoice.state = 'approved';
    invoice.approval_refusal = 'decision_not_allowed';
    if (invoice.values) invoice.values = { ...invoice.values, kind: 'credit_note' };
    return {
      canReopen: Promise.resolve(mode === 'released'),
      credits: Promise.resolve(mode === 'assigned_failed' ? null : []),
    };
  }
  if (
    mode === 'one' ||
    mode === 'two' ||
    mode === 'closed' ||
    mode === 'part_received' ||
    mode === 'part_closed'
  ) {
    invoice.state = 'approved';
    invoice.approval_refusal = 'decision_not_allowed';
    const closed = mode === 'closed' || mode === 'part_closed';
    const rows = ['first', 'second'].slice(0, mode === 'two' ? 2 : closed ? 0 : 1);
    const received_cents = mode === 'part_received' ? 11900 : 0;
    const open_cents = window.changedCredit ? 11900 : item.open_cents - received_cents;
    return {
      canReopen: Promise.resolve(mode === 'closed'),
      credits: Promise.resolve(
        rows.map((expected_credit_id) => ({
          ...item,
          reason: expected_credit_id === 'second' ? 'Ersatzteil' : item.reason,
          open_cents,
          received_cents,
          expected_credit_id,
        })),
      ),
    };
  }
  const amount = mode === 'partial' ? 11900 : 14637;
  if (invoice.values)
    invoice.values = {
      ...invoice.values,
      kind: 'credit_note',
      invoice_number: 'GS-30131',
      net_cents: mode === 'partial' ? 10000 : 12300,
      tax_cents: mode === 'partial' ? 1900 : 2337,
      gross_cents: amount,
    };
  const match = {
    ...item,
    id: 'first',
    open_cents: window.changedCredit ? 15000 : item.open_cents,
    invoice_open_cents: mode === 'paid' ? 0 : 148750,
    covered_cents: amount,
    set_off_cents: mode === 'paid' ? 0 : amount,
  };
  const expected_credits = [match];
  if (mode === 'many')
    expected_credits.push({
      ...match,
      id: 'second',
      invoice_number: 'NL-22',
      open_cents: window.changedCredit ? 17000 : 16000,
    });
  return { credits: Promise.resolve({ credit_cents: amount, unassigned_cents: amount, expected_credits }) };
}
export async function readApprovedNotes() {
  if (window.answerNotes) await new Promise<void>((resolve) => (window.answerNotes = resolve));
  return {
    success: true,
    notes: [
      {
        id: 'note',
        version: 3,
        invoice_number: 'GS-3',
        issue_date: '2026-12-28',
        unassigned_cents: 11900,
        credit_cents: 11900,
        covered_cents: 11900,
        set_off_cents: 10000,
      },
    ],
  };
}
export async function writeInvoiceCredit(input: CreditIntent) {
  const error = await holdWrite(input.kind, input);
  if (error === 'lost') throw new Error('answer lost');
  if (!error) {
    window.invoiceRevision = 3;
    window.invoiceState = 'approved';
    if (input.kind === 'assign') {
      window.creditMode = input.approve ? 'assigned' : 'part_received';
      window.creditSetOff = input.setOff;
    } else if (window.creditMode === 'part_received') window.creditMode = 'part_closed';
    else window.creditMode = input.kind === 'expect' || window.creditMode === 'two' ? 'one' : 'closed';
  }
  if (!window.deferCredit) window.dispatchEvent(new Event(ROUTE_REFRESH_EVENT));
  return error ? { success: false, error } : { success: true, id: 'saved' };
}
