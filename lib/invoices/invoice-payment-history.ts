import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

import type { CustomerOpenItem } from './open-items';

const cents = z.number().int().nonnegative();
export const agreedSkonto = z
  .object({
    until: z.iso.date(),
    basis_points: cents.nullable(),
    amount_cents: cents.nullable(),
  })
  .transform((term) => ({
    until: term.until,
    basisPoints: term.basis_points,
    amountCents: term.amount_cents,
  }))
  .nullable();

const fact = z.object({
  id: uuidSchema,
  invoice_id: uuidSchema.nullable(),
  supplier_invoice_id: uuidSchema.nullable(),
  kind: z.enum(['payment', 'refund', 'skonto', 'reduction']),
  amount_cents: cents.positive(),
  payment_date: z.iso.date(),
  recorded_by_name: z.string().nullable(),
  note: z.string().nullable(),
  reverses_payment_id: uuidSchema.nullable(),
});
const snapshot = z.object({
  invoice_id: uuidSchema.optional(),
  supplier_invoice_id: uuidSchema.optional(),
  owed_cents: z.number().int(),
  paid_cents: cents,
  refunded_cents: cents,
  reduction_cents: cents,
  skonto_cents: cents,
  open_cents: cents,
  credit_cents: cents,
  days_overdue: cents,
  due_date: z.iso.date().nullable(),
  agreed_skonto: agreedSkonto,
  facts: z.array(fact),
});

function recorded(row: z.output<typeof fact>) {
  return { day: row.payment_date, author: row.recorded_by_name, note: row.note };
}

/** SQL orders by recording time and id. A reversal can precede its original in a tie. */
export function invoicePaymentsOf(
  value: unknown,
  invoiceId: string,
  side: 'customer' | 'supplier' = 'customer',
): InvoicePayments {
  const row = snapshot.parse(value);
  const supplier = side === 'supplier';
  if (
    (supplier ? row.supplier_invoice_id : row.invoice_id) !== invoiceId ||
    (supplier ? row.invoice_id : row.supplier_invoice_id) !== undefined ||
    row.facts.some(
      (entry) =>
        entry.invoice_id !== (supplier ? null : invoiceId) ||
        entry.supplier_invoice_id !== (supplier ? invoiceId : null),
    ) ||
    (row.open_cents && row.credit_cents)
  )
    throw new Error('invalid_invoice_balance');
  const reversals = new Map<string, ReturnType<typeof recorded>>();
  for (const entry of row.facts) {
    if (entry.reverses_payment_id) reversals.set(entry.reverses_payment_id, recorded(entry));
  }
  const entries = row.facts
    .filter((entry) => !entry.reverses_payment_id)
    .reverse()
    .map((entry) => ({
      id: entry.id,
      kind: entry.kind,
      amountCents: entry.amount_cents,
      ...recorded(entry),
      reversal: reversals.get(entry.id) ?? null,
    }));
  if (entries.length + entries.filter((entry) => entry.reversal).length !== row.facts.length)
    throw new Error('invalid_invoice_reversal');
  return {
    entries,
    paidCents: row.paid_cents,
    refundedCents: row.refunded_cents,
    skontoCents: row.skonto_cents,
    reductionCents: row.reduction_cents,
    owedCents: row.owed_cents,
    reducibleCents: Math.max(0, row.owed_cents - row.skonto_cents - row.reduction_cents),
    openCents: row.open_cents,
    creditCents: row.credit_cents,
    dueDate: row.due_date,
    daysOverdue: row.days_overdue,
    agreedSkonto: row.agreed_skonto,
  };
}
export type InvoicePayments = Pick<
  CustomerOpenItem,
  'owedCents' | 'daysOverdue' | 'openCents' | 'creditCents' | 'dueDate' | 'reducibleCents' | 'agreedSkonto'
> & {
  paidCents: number;
  refundedCents: number;
  skontoCents: number;
  reductionCents: number;
  entries: (ReturnType<typeof recorded> & {
    id: string;
    kind: z.output<typeof fact>['kind'];
    amountCents: number;
    reversal: ReturnType<typeof recorded> | null;
  })[];
};
