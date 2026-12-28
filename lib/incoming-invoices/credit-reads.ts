import 'server-only';

import { readProfileNamesById } from '@/lib/orders/billing-time-reads';
import { logError } from '@/lib/logging';
import { resolveManagerContext } from '@/lib/org/manager-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

const cents = z.number().int().nonnegative();
const number = z.string().nullable();
const expected = z.object({
  actor_name: z.string().nullable().default(null),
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
    const { userId, orgId } = caller.context;
    const db = createSupabaseAdminClient();
    if (note) {
      const { data, error } = await db.rpc('get_expected_credits_for_note', {
        p_actor_id: userId,
        p_organization_id: orgId,
        p_credit_note_id: id.data,
      });
      if (error) throw error;
      const result = matches.parse(data);
      await resolveActors(result.expected_credits, orgId);
      return result;
    }
    // The function orders by recorded_at, expected_credit_id before PostgREST ranges the rows.
    const { data, error } = await readCompleteRows(
      (from, to) =>
        db
          .rpc('list_expected_supplier_credits', {
            p_actor_id: userId,
            p_organization_id: orgId,
            p_supplier_invoice_id: id.data,
          })
          .range(from, to),
      LIST_ROW_CAP,
    );
    if (error) throw error;
    const rows = credits
      .parse(data)
      .filter((row) => row.supplier_invoice_id === id.data && row.open_cents > 0);
    await resolveActors(rows, orgId);
    return rows;
  } catch (error) {
    logError('invoice credits unavailable', error);
    return null;
  }
}

async function resolveActors(rows: (OpenCredit | NoteMatches['expected_credits'][number])[], orgId: string) {
  if (!rows.length) return;
  const ids = rows.map((row) => ('id' in row ? row.id : row.expected_credit_id));
  try {
    const { data, error } = await readInBatches(ids, (batch) =>
      createSupabaseAdminClient()
        .from('supplier_expected_credits')
        .select('id, recorded_by')
        .eq('organization_id', orgId)
        .in('id', [...batch]),
    );
    if (error) throw error;
    const names = await readProfileNamesById(data.map((row) => row.recorded_by));
    const byCredit = new Map(data.map((row) => [row.id, names?.get(row.recorded_by)]));
    for (const row of rows)
      row.actor_name = byCredit.get('id' in row ? row.id : row.expected_credit_id) ?? null;
    if (rows.some((row) => !row.actor_name))
      logError('missing invoice credit actor', new Error('name unavailable'));
  } catch (error) {
    // best-effort: a missing name must leave the balance and its actions available.
    logError('invoice credit actors unavailable', error);
  }
}
