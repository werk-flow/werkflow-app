import 'server-only';

import { logError } from '@/lib/logging';
import { resolveManagerContext } from '@/lib/org/manager-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows } from '@/lib/supabase/query-batches';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

const cents = z.number().int().nonnegative();
const number = z.string().nullable();
const expected = z.object({
  recorded_at: z.iso.datetime({ offset: true }),
  reason: z.string(),
  open_cents: cents,
  invoice_number: number,
  supplier_invoice_id: uuidSchema,
});
const fit = z.object({ id: uuidSchema, covered_cents: cents.positive(), set_off_cents: cents });
export const approvedNotes = z.array(
  fit.extend({
    version: cents.positive(),
    invoice_number: number,
    issue_date: z.iso.date().nullable(),
    gross_cents: cents,
    unassigned_cents: cents.positive(),
    credit_cents: cents,
  }),
);
export type ApprovedNote = z.output<typeof approvedNotes>[number];
const matches = z.object({
  credit_cents: cents.nullable(),
  unassigned_cents: cents.nullable(),
  expected_credits: z.array(expected.extend({ ...fit.shape, invoice_open_cents: cents })),
});
const credits = z.array(expected.extend({ expected_credit_id: uuidSchema, received_cents: cents }));
export type OpenCredit = z.output<typeof credits>[number];
export type NoteMatches = z.output<typeof matches>;
export type CreditRead = Promise<NoteMatches | OpenCredit[] | null>;

export async function readInvoiceCredits(
  organizationId: string,
  invoiceId: string,
  note: boolean,
): CreditRead {
  try {
    const caller = await resolveManagerContext();
    const id = uuidSchema.safeParse(invoiceId);
    if (!caller.success || caller.context.orgId !== organizationId || !id.success) return null;
    const actor = { p_actor_id: caller.context.userId, p_organization_id: caller.context.orgId };
    const db = createSupabaseAdminClient();
    if (note) {
      const { data, error } = await db.rpc('get_expected_credits_for_note', {
        ...actor,
        p_credit_note_id: id.data,
      });
      if (error) throw error;
      return matches.parse(data);
    }
    // The function orders by recorded_at, expected_credit_id before PostgREST ranges the rows.
    const { data, error } = await readCompleteRows(
      (from, to) =>
        db
          .rpc('list_expected_supplier_credits', { ...actor, p_supplier_invoice_id: id.data })
          .range(from, to),
      LIST_ROW_CAP,
    );
    if (error) throw error;
    return credits.parse(data).filter((row) => row.supplier_invoice_id === id.data && row.open_cents > 0);
  } catch (error) {
    logError('invoice credits unavailable', error);
    return null;
  }
}
