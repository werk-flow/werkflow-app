import type { CreditRead } from '@/lib/incoming-invoices/credit-reads';
import type { SupplierPayments } from '@/lib/incoming-invoices/payment-read';
import type { InvoiceRecord } from '@/lib/incoming-invoices/record-schema';
import type { InvoiceReversals } from '@/lib/incoming-invoices/reversal-read';
import { holdWrite } from './held-write-boundary';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';

type Kind = 'order' | 'assignment' | 'setOff';
declare global {
  interface Window {
    /** What the database holds about the three entries of NL-204518 and GS-30131. */
    invoiceEntries?: {
      undone: Partial<Record<Kind, string>>;
      failed?: boolean;
      /** Only the read of the open expectations fails. */
      creditsFailed?: boolean;
      /** The document on screen is the credit note. */
      note?: boolean;
      /** A second expectation is open beside the one that GS-30131 settles. */
      several?: boolean;
      /** The page was read before the entries were recorded. */
      unseen?: boolean;
      /** An accepted reversal waits for the spec's own refresh. */
      deferred?: boolean;
    };
  }
}
const day = (date: string) => ({ recorded_at: date + 'T10:00:00Z', recorded_by_name: 'Mara Muster' });
const ids = {
  order: '50000000-0000-4000-8000-000000000001',
  assignment: '50000000-0000-4000-8000-000000000002',
  setOff: '50000000-0000-4000-8000-000000000003',
};
const undoIds = {
  order: '60000000-0000-4000-8000-000000000001',
  assignment: '60000000-0000-4000-8000-000000000002',
  setOff: '60000000-0000-4000-8000-000000000003',
};
const other = '40000000-0000-4000-8000-000000000002';
const amount_cents = 14637;
const expectation = { expected_reason: 'Preisnachlass fehlt.', expected_at: day('2026-12-22').recorded_at };

function reversal(kind: Kind) {
  const reason = window.invoiceEntries?.undone[kind];
  return reason === undefined ? null : { id: undoIds[kind], ...day('2026-12-28'), reason };
}

/** Without entries of its own, a fixture's credits and payments still decide whether it can reopen. */
function blockerOf({ credits }: { credits?: CreditRead }): InvoiceReversals['reopen_blocker'] {
  const mode = window.creditMode;
  if (mode === 'assigned') return { code: 'credit_note_in_use' };
  if (credits && mode !== 'closed') return { code: 'credit_still_expected' };
  return window.paymentMode === 'offset' ? { code: 'supplier_invoice_set_off' } : null;
}

export function reversalSnapshot(
  invoice: InvoiceRecord,
  snapshot: { credits?: CreditRead },
): { credits?: CreditRead; reversals?: Promise<InvoiceReversals | null> } {
  const world = window.invoiceEntries;
  const none = { order_links: [], assignments: [] };
  if (!world) {
    const failed = window.creditMode === 'assigned_failed';
    return {
      reversals: Promise.resolve(failed ? null : { ...none, reopen_blocker: blockerOf(snapshot) }),
    };
  }
  if (world.note && invoice.values)
    invoice.values = {
      ...invoice.values,
      kind: 'credit_note',
      invoice_number: 'GS-30131',
      gross_cents: amount_cents,
      lines: [],
    };
  if (world.failed) return { reversals: Promise.resolve(null) };
  if (world.unseen)
    return { credits: Promise.resolve([]), reversals: Promise.resolve({ ...none, reopen_blocker: null }) };
  const undone = reversal('assignment');
  const open = [
    ...(undone ? [{ id: 'expectation', reason: expectation.expected_reason }] : []),
    ...(world.several ? [{ id: 'second', reason: 'Ersatzteil' }] : []),
  ].map(({ id, reason }) => ({
    expected_credit_id: id,
    reason,
    supplier_invoice_id: invoice.id,
    invoice_number: 'NL-204518',
    actor_name: 'Mara Muster',
    recorded_at: expectation.expected_at,
    open_cents: amount_cents,
    received_cents: 0,
  }));
  const blocked = !world.note
    ? ({ code: 'credit_still_expected' } as const)
    : !undone
      ? ({ code: 'credit_note_in_use' } as const)
      : reversal('setOff')
        ? null
        : ({ code: 'supplier_invoice_set_off' } as const);
  return {
    ...(!world.note && { credits: Promise.resolve(world.creditsFailed ? null : open) }),
    reversals: Promise.resolve({
      reopen_blocker: blocked,
      order_links: world.note
        ? []
        : [{ id: ids.order, order_number: 'B-2026-0214', ...day('2026-12-22'), reversal: reversal('order') }],
      assignments: [
        {
          id: ids.assignment,
          ...day('2026-12-27'),
          ...expectation,
          amount_cents,
          expected_credit_id: 'expectation',
          supplier_invoice_id: world.note ? other : invoice.id,
          invoice_number: 'NL-204518',
          credit_note_id: world.note ? invoice.id : other,
          credit_note_number: 'GS-30131',
          reversal: undone,
        },
      ],
    }),
  };
}

/** The balance with the set-off of GS-30131, and with its reversal. */
export function withSetOff(balance: SupplierPayments): SupplierPayments {
  const world = window.invoiceEntries;
  if (!world || world.unseen) return balance;
  const undone = reversal('setOff');
  const active = undone ? 0 : amount_cents;
  const row = {
    id: ids.setOff,
    ...day('2026-12-27'),
    amount_cents,
    other_document_id: other,
    other_document_number: world.note ? 'NL-204518' : 'GS-30131',
    other_document_kind: world.note ? 'invoice' : 'credit_note',
    reverses_id: null,
    reason: null,
  } as const;
  return {
    ...balance,
    openCents: world.note ? 0 : 148750 - active,
    creditCents: world.note ? amount_cents - active : 0,
    setOffCents: active,
    offsets: [row, ...(undone ? [{ ...row, ...undone, reverses_id: row.id }] : [])],
  };
}

export async function reverseInvoiceEntry(input: { kind: Kind; reason: string }) {
  const error = await holdWrite(input.kind, input);
  if (error === 'lost') throw new Error('answer lost');
  const world = window.invoiceEntries;
  // Somebody else was faster where the database no longer finds the entry.
  if (world && (!error || error.endsWith('_not_found'))) {
    world.undone = { ...world.undone, [input.kind]: error ? 'Von Kim' : input.reason };
  }
  if (!world?.deferred) window.dispatchEvent(new Event(ROUTE_REFRESH_EVENT));
  return error ? { success: false, error } : { success: true, id: undoIds[input.kind] };
}
