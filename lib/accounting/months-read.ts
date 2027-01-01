import 'server-only';

import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP } from '@/lib/supabase/query-batches';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

const firstDay = z.iso.date().refine((value) => value.endsWith('-01'));
const count = z.number().int().nonnegative();
const facts = { month: firstDay, document_count: count, sum_cents: z.number().int() };
const monthRow = z.discriminatedUnion('state', [
  z.object({ ...facts, state: z.literal('open'), finding_count: count.nullable() }),
  z.object({
    ...facts,
    state: z.enum(['draft', 'handed_over', 'accepted', 'rejected', 'replaced']),
    state_at: z.iso.datetime({ offset: true }),
    export_id: uuidSchema,
    number: count,
    period_from: z.iso.date(),
    period_to: z.iso.date(),
    replaces_export_id: uuidSchema.nullable(),
    replaces_number: count.nullable(),
  }),
]);
export const accountingMonthsPage = z.object({ rows: z.array(monthRow), next_before: firstDay.nullable() });

export type AccountingMonth = z.output<typeof monthRow>;
export type AccountingMonths =
  | { kind: 'months'; rows: AccountingMonth[] }
  | { kind: 'no-accounts' }
  | { kind: 'no-months'; month: string };

/** Only an empty list needs to distinguish first setup from waiting for the first month. */
async function emptyMonths(organizationId: string, current: string): Promise<AccountingMonths> {
  const { data, error } = await createSupabaseAdminClient()
    .from('accounting_mapping_versions')
    .select('customer_invoices_from,customer_payments_from,supplier_invoices_from,supplier_payments_from')
    .eq('organization_id', organizationId)
    .order('version', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error('accounting_mapping_read_failed');
  if (!data) return { kind: 'no-accounts' };
  const first = Object.values(data)
    .filter((day): day is string => Boolean(day))
    .sort()[0];
  const month = first && first > current ? `${first.slice(0, 7)}-01` : current;
  return { kind: 'no-months', month };
}

/** The RPC pages by whole months, so a replacement and its predecessor always arrive together. */
export async function readAccountingMonths(
  actorId: string,
  organizationId: string,
): Promise<AccountingMonths> {
  const current = `${getBusinessTodayIso().slice(0, 7)}-01`;
  const db = createSupabaseAdminClient();
  const rows: AccountingMonth[] = [];
  let before: string | null = null;
  do {
    const { data, error } = await db.rpc('list_accounting_months', {
      p_actor_id: actorId,
      p_organization_id: organizationId,
      ...(before && { p_before: before }),
      p_limit: 60,
    });
    const parsed = accountingMonthsPage.safeParse(data);
    if (error || !parsed.success) throw new Error('accounting_months_read_failed');
    const { rows: batch, next_before: next } = parsed.data;
    if (next && (next !== batch.at(-1)?.month || (before && next >= before)))
      throw new Error('accounting_months_invalid_cursor');
    rows.push(...batch);
    if (rows.length > LIST_ROW_CAP) throw new Error('accounting_months_overflow');
    before = next;
  } while (before);
  const ended = rows.filter((row) => row.month < current);
  return ended.length ? { kind: 'months', rows: ended } : emptyMonths(organizationId, current);
}
