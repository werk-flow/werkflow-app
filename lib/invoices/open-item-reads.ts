import 'server-only';

import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { LIST_PAGE_SIZE, lastListPage } from '@/lib/ui/list-pagination';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import type { OpenItemFigures, OpenItemListQuery, OpenItemPage } from './open-items';
import { INVOICE_KINDS, ISSUED_STATUSES } from './types';

// Internal readers of „Offene Posten“. Both functions check in the database that the actor is Admin or Büro of the
// organization; the page has authorized them before. A failed or malformed read throws, it never becomes an empty list.

const cents = z.number().int();
const count = z.number().int().nonnegative();
const facts = {
  id: uuidSchema,
  number: z.string().nullable(),
  phone: z.string().nullable(),
  due_date: z.iso.date().nullable(),
  deadline: z.iso.date().nullable(),
  days_overdue: z.number().int().nullable(),
  owed_cents: cents,
  reducible_cents: count,
  open_cents: cents,
  credit_cents: cents,
  expected_credit_cents: cents,
  set_off_invoice_count: count,
  agreed_skonto: z
    .object({ until: z.iso.date(), basis_points: count.nullable(), amount_cents: cents.nullable() })
    .nullable(),
};
const customerRow = z.object({
  ...facts,
  kind: z.enum(INVOICE_KINDS),
  status: z.enum(ISSUED_STATUSES),
  customer_name: z.string(),
  recipient_name: z.string().nullable(),
});
const supplierRow = z.object({
  ...facts,
  kind: z.enum(['invoice', 'credit_note']),
  status: z.enum(['approved', 'rejected']),
  supplier_name: z.string().nullable(),
});

const page = { total: count, has_any: z.boolean() };
const customerPage = z.object({ ...page, rows: z.array(customerRow).max(LIST_PAGE_SIZE) });
const supplierPage = z.object({ ...page, rows: z.array(supplierRow).max(LIST_PAGE_SIZE) });

function openItemFactsOf(
  row: Omit<z.output<typeof customerRow>, 'kind' | 'status' | 'customer_name' | 'recipient_name'>,
) {
  return {
    id: row.id,
    setOffInvoiceCount: row.set_off_invoice_count,
    agreedSkonto: row.agreed_skonto && {
      until: row.agreed_skonto.until,
      basisPoints: row.agreed_skonto.basis_points,
      amountCents: row.agreed_skonto.amount_cents,
    },
    number: row.number,
    phone: row.phone,
    dueDate: row.due_date,
    deadline: row.deadline,
    daysOverdue: row.days_overdue ?? 0,
    owedCents: row.owed_cents,
    reducibleCents: row.reducible_cents,
    openCents: row.open_cents,
    creditCents: row.credit_cents,
    expectedCreditCents: row.expected_credit_cents,
  };
}

/** One page of a side's open items in the database's order: the nearest deadline first, credits last. */
export async function readOpenItemPage(
  actorId: string,
  organizationId: string,
  query: OpenItemListQuery,
): Promise<OpenItemPage> {
  const selected = await createSupabaseAdminClient().rpc('list_open_item_page', {
    p_actor_id: actorId,
    p_organization_id: organizationId,
    p_side: query.side,
    p_overdue_only: query.overdueOnly,
    p_search: query.search.trim(),
    p_page: query.page,
    p_page_size: LIST_PAGE_SIZE,
  });
  if (selected.error) throw new Error('open_item_page_read_failed');
  const answer = openItemPageOf(query, selected.data);
  // The last item of the last page was paid, or the address is old: show what is now the last page.
  const last = lastListPage(answer.total);
  return answer.items.length === 0 && query.page > last
    ? readOpenItemPage(actorId, organizationId, { ...query, page: last })
    : answer;
}

function openItemPageOf(query: OpenItemListQuery, data: unknown): OpenItemPage {
  if (query.side === 'customer') {
    const parsed = customerPage.safeParse(data);
    if (!parsed.success) throw new Error('open_item_page_read_failed');
    return {
      side: 'customer',
      page: query.page,
      total: parsed.data.total,
      hasAny: parsed.data.has_any,
      items: parsed.data.rows.map((row) => ({
        ...openItemFactsOf(row),
        kind: row.kind,
        status: row.status,
        customerName: row.customer_name,
        recipientName: row.recipient_name,
      })),
    };
  }
  const parsed = supplierPage.safeParse(data);
  if (!parsed.success) throw new Error('open_item_page_read_failed');
  return {
    side: 'supplier',
    page: query.page,
    total: parsed.data.total,
    hasAny: parsed.data.has_any,
    items: parsed.data.rows.map((row) => ({
      ...openItemFactsOf(row),
      kind: row.kind,
      status: row.status,
      supplierName: row.supplier_name,
    })),
  };
}

const figure = z
  .object({ open_cents: cents, overdue_cents: cents, item_count: count, overdue_count: count })
  .transform((row) => ({
    openCents: row.open_cents,
    overdueCents: row.overdue_cents,
    itemCount: row.item_count,
    overdueCount: row.overdue_count,
  }));
const figuresSchema = z.object({ customer: figure, supplier: figure });

/** What is open and overdue on both sides, from one moment. */
export async function readOpenItemFigures(actorId: string, organizationId: string): Promise<OpenItemFigures> {
  const selected = await createSupabaseAdminClient().rpc('get_open_item_figures', {
    p_actor_id: actorId,
    p_organization_id: organizationId,
  });
  const parsed = figuresSchema.safeParse(selected.data);
  if (selected.error || !parsed.success) throw new Error('open_item_figures_read_failed');
  return parsed.data;
}
