import { addLocalDays, addLocalMonthsClamped } from '@werkflow/domain/berlin';
import { isValidIsoDate } from '@/lib/calendar/date-range';
import { isDatevDate } from '@/lib/datev/format';
import { invoiceKindSchema } from '@/lib/invoices/types';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { bookedValues, handoverChangesSchema, previewBooking } from './handover-changes';
import {
  bookingProblem,
  documentRef,
  exportKind,
  monthFindingSchema,
  previewPartner,
} from './month-findings';

const count = z.number().int().nonnegative();
const total = z.object({
  documents: count,
  bookings: count,
  debit_cents: count,
  credit_cents: count,
  open_change_cents: z.number().int(),
});
const day = z.string().refine(isDatevDate);
export const exportPeriod = z.object({
  period_from: day,
  period_to: day,
  covered_kinds: z.array(exportKind).min(1),
  replaces_export_id: uuidSchema.nullable(),
  totals: z.partialRecord(exportKind, total),
});

/** For a new batch only. The server supplies today's Berlin date. A correction keeps the saved range. */
export function endedAccountingMonth(
  month: string,
  today: string,
): { period_from: string; period_to: string } | null {
  const period_from = month + '-01';
  if (!isDatevDate(period_from) || !isValidIsoDate(today) || month >= today.slice(0, 7)) return null;
  return { period_from, period_to: addLocalDays(addLocalMonthsClamped(period_from, 1), -1) };
}

const previewDocument = documentRef.extend({
  invoice_kind: invoiceKindSchema.nullable(),
  partner: previewPartner,
  sum_cents: z.number().int().nullable(),
  bookings: z.array(previewBooking.extend({ problems: z.array(bookingProblem) })).min(1),
});
const preview = exportPeriod.extend({
  document_count: count,
  sum_cents: z.number().int(),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  documents: z.array(previewDocument),
  findings: z.array(monthFindingSchema),
  changes: handoverChangesSchema.nullable(),
});
type Preview = z.output<typeof preview>;
type Document = z.output<typeof previewDocument>;
type Line = Pick<z.output<typeof previewBooking>, 'amount_cents' | 'side' | 'contra_account_number'>;
type ControlDocument = Pick<
  Document,
  'kind' | 'source_id' | 'is_reversal' | 'document_date' | 'sum_cents'
> & { bookings: Line[]; partner: { account_number: string | null } };

export function accountingDocumentKey(doc: Pick<Document, 'kind' | 'source_id' | 'is_reversal'>): string {
  return `${doc.kind}:${doc.source_id}:${doc.is_reversal}`;
}

export function signedBooking(kind: Document['kind'], side: Line['side'], amount: number): number {
  return (side === 'debit') === kind.startsWith('customer') ? amount : -amount;
}

export function bookingDirections(doc: ControlDocument): string[] {
  const account = doc.partner.account_number;
  return doc.bookings.flatMap(({ side, contra_account_number: contra }) => {
    if (account && contra) return [side === 'debit' ? `${account} an ${contra}` : `${contra} an ${account}`];
    const missing = [];
    if (!account)
      missing.push(doc.kind.startsWith('customer') ? 'Debitorennummer fehlt' : 'Kreditorennummer fehlt');
    if (!contra) missing.push('Konto fehlt');
    return missing;
  });
}

// Reconcile the supplied controls, including every zero kind. SQL sum ignores null amounts,
// but a document with no amount at all has a null sum, never a zero-valued invoice.
export function totalsMatch(period: z.output<typeof exportPeriod>, documents: ControlDocument[]): boolean {
  const { covered_kinds: kinds, totals, period_from, period_to } = period;
  if (
    period_from > period_to ||
    new Set(kinds).size !== kinds.length ||
    Object.keys(totals).length !== kinds.length
  )
    return false;
  const seen = new Set<string>();
  const computed = new Map(
    kinds.map((kind) => [
      kind,
      { documents: 0, bookings: 0, debit_cents: 0, credit_cents: 0, open_change_cents: 0 },
    ]),
  );
  for (const doc of documents) {
    const key = accountingDocumentKey(doc);
    const control = computed.get(doc.kind);
    if (!control || seen.has(key)) return false;
    if (doc.document_date && (doc.document_date < period_from || doc.document_date > period_to)) return false;
    seen.add(key);
    control.documents++;
    let sum: number | null = null;
    for (const line of doc.bookings) {
      control.bookings++;
      if (line.amount_cents === null) continue;
      if (line.side === 'debit') control.debit_cents += line.amount_cents;
      else control.credit_cents += line.amount_cents;
      sum = (sum ?? 0) + signedBooking(doc.kind, line.side, line.amount_cents);
    }
    if (doc.sum_cents !== sum) return false;
    control.open_change_cents += sum ?? 0;
  }
  return kinds.every((kind) => {
    const stated = totals[kind];
    const actual = computed.get(kind);
    return (
      stated &&
      actual &&
      stated.documents === actual.documents &&
      stated.bookings === actual.bookings &&
      stated.debit_cents === actual.debit_cents &&
      stated.credit_cents === actual.credit_cents &&
      stated.open_change_cents === actual.open_change_cents
    );
  });
}

function validPreview(p: Preview): boolean {
  if ((p.changes === null) !== (p.replaces_export_id === null) || p.document_count !== p.documents.length)
    return false;
  if (p.changes) {
    // Removed bookings can be the only changes to a document still in the file.
    const current = new Set(p.documents.map((d) => d.source_id + ':' + d.is_reversal));
    for (const change of p.changes.documents) {
      if (
        !current.delete(change.source_id + ':' + change.is_reversal) &&
        change.bookings.some((line) => line.after !== null)
      )
        return false;
    }
    if (current.size !== p.changes.unchanged_count) return false;
  }
  if (!totalsMatch(p, p.documents)) return false;
  const sum = Object.values(p.totals).reduce((n, t) => n + BigInt(t.open_change_cents), BigInt(0));
  if (sum !== BigInt(p.sum_cents)) return false;
  const reasons = new Map(
    p.documents.map((d) => [accountingDocumentKey(d), new Set<z.output<typeof bookingProblem>>()]),
  );
  for (const finding of p.findings) {
    for (const ref of finding.documents) {
      if (!p.covered_kinds.includes(ref.kind)) return false;
      if (finding.reason === 'earlier_period') {
        if (!ref.document_date || ref.document_date >= p.period_from) return false;
        continue;
      }
      const reported = reasons.get(accountingDocumentKey(ref));
      if (!reported) return false;
      reported.add(finding.reason);
    }
  }
  return p.documents.every((doc) => {
    if (doc.kind === 'customer_invoice' && (!doc.invoice_kind || doc.invoice_id !== doc.source_id))
      return false;
    const reported = reasons.get(accountingDocumentKey(doc));
    return doc.bookings.every((line) => {
      const has = (reason: z.output<typeof bookingProblem>) => line.problems.includes(reason);
      return (
        line.problems.every(
          (reason) => reported?.has(reason) || (reason === 'account_missing' && line.purpose === null),
        ) &&
        (doc.document_date !== null || has('date_missing')) &&
        (doc.document_number !== null || has('document_number_missing')) &&
        (doc.partner.account_number !== null || has('partner_account_missing')) &&
        (line.contra_account_number !== null || has('account_missing')) &&
        (line.purpose !== null || has('amounts_do_not_add_up')) &&
        (bookedValues.shape.amount_cents.safeParse(line.amount_cents).success ||
          has('amount_out_of_range') ||
          has('amounts_do_not_add_up') ||
          has('tax_split_missing'))
      );
    });
  });
}

function closeBlocker(p: Preview) {
  if (p.covered_kinds.some((kind) => kind !== 'customer_invoice'))
    return 'accounting_export_kind_not_supported';
  if (p.findings.length) return 'accounting_export_blocked';
  if (!p.documents.length) return 'accounting_export_empty';
  if (p.changes?.is_changed === false) return 'unchanged';
  if ((p.totals.customer_invoice?.bookings ?? 0) > 99999) return 'accounting_export_too_large';
  return null;
}
type MonthPreview = Omit<Preview, 'documents'> & {
  documents: (Document & { directions: string[] })[];
  closeBlocker: ReturnType<typeof closeBlocker>;
};

/** A broken RPC answer fails the entire read. Never send schema errors or raw input to the page. */
export function parseMonthPreview(answer: unknown): MonthPreview {
  const parsed = preview.safeParse(answer);
  if (!parsed.success || !validPreview(parsed.data)) throw new Error('accounting_preview_invalid');
  const data = parsed.data;
  return {
    ...data,
    documents: data.documents.map((doc) => ({ ...doc, directions: bookingDirections(doc) })),
    closeBlocker: closeBlocker(data),
  };
}
