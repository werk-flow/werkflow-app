import 'server-only';

import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { LIST_PAGE_SIZE, lastListPage } from '@/lib/ui/list-pagination';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { incomingStates, type IncomingQuery } from './list';

const day = z.iso.date().nullable();
const name = z.string().nullable();
const count = z.number().int().nonnegative();
const answer = z.object({
  total: count,
  has_any: z.boolean(),
  to_check_count: count,
  disputed_count: count,
  credit_expected_count: count,
  rows: z
    .array(
      z.object({
        id: uuidSchema,
        state: z.enum(incomingStates),
        document_name: z.string(),
        supplier_name: name,
        seller_name: name,
        kind: z.enum(['invoice', 'credit_note']).nullable(),
        invoice_number: name,
        gross_cents: z.number().int().nullable(),
        due_date: day,
        skonto_until: day,
        deadline: day,
        skonto_missing: z.boolean(),
        duplicates: z.array(z.object({ invoice_number: name })),
      }),
    )
    .max(LIST_PAGE_SIZE),
});
export type IncomingPage = z.output<typeof answer> & { page: number; today: string };

/** The office page checks membership, and the function checks it again before reading any invoice. */
export async function readIncomingPage(
  actorId: string,
  orgId: string,
  query: IncomingQuery,
): Promise<IncomingPage> {
  const today = getBusinessTodayIso();
  const { data, error } = await createSupabaseAdminClient().rpc('list_supplier_invoice_page', {
    p_actor_id: actorId,
    p_organization_id: orgId,
    p_page: query.page,
    p_page_size: LIST_PAGE_SIZE,
    p_today: today,
    p_search: query.search.trim(),
    ...(query.status !== 'all' && { p_state: query.status }),
  });
  const parsed = answer.safeParse(data);
  if (error || !parsed.success) throw new Error('incoming_read_failed');
  const last = lastListPage(parsed.data.total);
  if (query.page > last) return readIncomingPage(actorId, orgId, { ...query, page: last });
  return { ...parsed.data, page: query.page, today };
}
