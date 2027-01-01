import 'server-only';

import { logError } from '@/lib/logging';
import { resolveManagerContext } from '@/lib/org/manager-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

const name = z.string().nullable();
const recorded = { id: uuidSchema, recorded_at: z.iso.datetime({ offset: true }), recorded_by_name: name };
const entry = z.object({ ...recorded, reversal: z.object({ ...recorded, reason: z.string() }).nullable() });
const answer = z.object({
  reopen_blocker: z
    .object({ code: z.enum(['credit_still_expected', 'credit_note_in_use', 'supplier_invoice_set_off']) })
    .nullable(),
  order_links: z.array(entry.extend({ order_number: name })),
  assignments: z.array(
    entry.extend({
      amount_cents: z.number().int().positive(),
      expected_credit_id: uuidSchema,
      expected_at: z.iso.datetime({ offset: true }),
      expected_reason: z.string(),
      supplier_invoice_id: uuidSchema,
      invoice_number: name,
      credit_note_id: uuidSchema,
      credit_note_number: name,
    }),
  ),
});
export type InvoiceReversals = z.output<typeof answer>;

/** The manual order links and credit assignments of one document, and what keeps it from reopening. */
export async function readInvoiceReversals(invoiceId: string): Promise<InvoiceReversals | null> {
  try {
    const caller = await resolveManagerContext();
    const id = uuidSchema.safeParse(invoiceId);
    if (!caller.success || !id.success) return null;
    const { data, error } = await createSupabaseAdminClient().rpc('get_supplier_invoice_reversals', {
      p_actor_id: caller.context.userId,
      p_organization_id: caller.context.orgId,
      p_supplier_invoice_id: id.data,
    });
    if (error) throw error;
    return answer.parse(data);
  } catch (error) {
    logError('invoice reversals unavailable', error);
    return null;
  }
}
