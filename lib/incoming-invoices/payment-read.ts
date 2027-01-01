import 'server-only';

import { invoicePaymentsOf, type InvoicePayments } from '@/lib/invoices/invoice-payment-history';
import { logError } from '@/lib/logging';
import { resolveActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows } from '@/lib/supabase/query-batches';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

const cents = z.number().int().positive();
const choice = z.object({
  supplier_invoice_id: uuidSchema,
  invoice_number: z.string().nullable(),
  due_date: z.iso.date().nullable(),
  open_cents: cents,
});
export type SetOffInvoice = z.output<typeof choice>;
const offset = z.object({
  id: uuidSchema,
  amount_cents: cents,
  recorded_at: z.iso.datetime({ offset: true }),
  recorded_by_name: z.string().nullable(),
  other_document_id: uuidSchema,
  other_document_kind: z.enum(['credit_note', 'invoice']),
  other_document_number: z.string().nullable(),
  reverses_id: uuidSchema.nullable(),
  reason: z.string().nullable(),
});
const detail = z.object({
  state: z.literal('approved'),
  set_off_cents: z.number().int().nonnegative(),
  set_offs: z.array(offset),
});
export type SupplierPayments = InvoicePayments & {
  offsets: z.output<typeof offset>[];
  setOffCents: number;
  setOffInvoiceCount: number;
};

/** Keep the linked invoice first, then due day and id, including across page boundaries. */
export async function readSetOffChoices(
  userId: string,
  orgId: string,
  creditNoteId: string,
): Promise<SetOffInvoice[]> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await readCompleteRows(
    (from, to) =>
      admin
        .rpc('list_set_off_invoices', {
          p_actor_id: userId,
          p_organization_id: orgId,
          p_credit_note_id: creditNoteId,
        })
        .range(from, to),
    LIST_ROW_CAP,
  );
  if (error) throw error;
  return z.array(choice).parse(data);
}

export async function readSupplierPayments(invoiceId: string): Promise<SupplierPayments | null> {
  try {
    const auth = await resolveActionContext();
    const id = uuidSchema.safeParse(invoiceId);
    if (!auth.success || !auth.context.isManagerOrAbove || !id.success) return null;
    const { userId, orgId } = auth.context;
    const { data, error } = await createSupabaseAdminClient().rpc('get_supplier_invoice_payments', {
      p_actor_id: userId,
      p_organization_id: orgId,
      p_supplier_invoice_id: id.data,
    });
    if (error) throw error;
    const { set_offs, set_off_cents } = detail.parse(data);
    const balance = invoicePaymentsOf(data, id.data, 'supplier');
    const choices =
      balance.creditCents && balance.owedCents < 0 ? await readSetOffChoices(userId, orgId, id.data) : [];
    return {
      ...balance,
      offsets: set_offs.reverse(),
      setOffCents: set_off_cents,
      setOffInvoiceCount: choices.length,
    };
  } catch (error) {
    logError('supplier payment read failed', error);
    return null;
  }
}
