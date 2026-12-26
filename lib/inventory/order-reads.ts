import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { jobDetailHref, projectDetailHref } from '@/lib/jobs/routes';
import { logError } from '@/lib/logging';
import { resolveManagerContext } from '@/lib/org/manager-context';
import { readProfileNamesById } from '@/lib/orders/billing-time-reads';
import type { AdminClient } from '@/lib/supabase/admin';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import { LIST_PAGE_SIZE } from '@/lib/ui/list-pagination';
import { uuidSchema } from '@/lib/validation/uuid';
import { readOrderGoodsReceipts } from './goods-receipt-reads';
import {
  toPurchaseOrderState,
  type PurchaseOrderDetail,
  type PurchaseOrderFilter,
  type PurchaseOrderLine,
  type PurchaseOrderPage,
  type PurchaseOrderTargetLabel,
} from './order-schemas';
import { toNumber } from './types';

// The reads of orders from a wholesaler (migration 20271020140001). Both
// tables are server-only; every reader here is for Admin and Büro, and keeps
// the organization filter as the tenant boundary.

const ORDER_COLUMNS =
  'id, state, supplier_order_number, kommission, created_at, created_by, cancelled_at, cancelled_by, supplier:inventory_suppliers(name), job:jobs(id, job_number, title), project:projects(id, project_number, name), location:inventory_locations(id, name)';
/** PostgREST's answer to a range past the last row. */
const RANGE_NOT_SATISFIABLE = 'PGRST103';

const ORDER_LINE_COLUMNS =
  'id, position, supplier_article_number, short_text, item_id, quantity, unit, unit_text, quantity_in_base_unit, base_unit, received_quantity_in_base_unit, price_cents, price_quantity';

type OrderLineRow = {
  id: string;
  position: number;
  supplier_article_number: string | null;
  short_text: string;
  item_id: string | null;
  quantity: number;
  unit: string | null;
  unit_text: string;
  quantity_in_base_unit: number | null;
  base_unit: string | null;
  received_quantity_in_base_unit: number;
  price_cents: number | null;
  price_quantity: number;
};

function toPurchaseOrderLine(line: OrderLineRow): PurchaseOrderLine {
  return {
    id: line.id,
    position: line.position,
    supplierArticleNumber: line.supplier_article_number,
    shortText: line.short_text,
    itemId: line.item_id,
    quantity: toNumber(line.quantity),
    unit: line.unit,
    unitText: line.unit_text,
    baseQuantity: line.quantity_in_base_unit === null ? null : toNumber(line.quantity_in_base_unit),
    baseUnit: line.base_unit,
    receivedBaseQuantity: toNumber(line.received_quantity_in_base_unit),
    priceCents: line.price_cents,
    priceQuantity: line.price_quantity,
  };
}

const ORDER_LIST_COLUMNS =
  'id, state, supplier_order_number, kommission, created_at, supplier:inventory_suppliers(name), job:jobs(id, job_number, title), project:projects(id, project_number, name), location:inventory_locations(id, name), lines:inventory_purchase_order_lines(count)';

type OrderTargetRow = {
  job: { id: string; job_number: string | null; title: string } | null;
  project: { id: string; project_number: string | null; name: string } | null;
  location: { id: string; name: string } | null;
};

/** The label and link of an order's or a basket's job, project or Lager. */
export function toTarget(row: OrderTargetRow): PurchaseOrderTargetLabel | null {
  if (row.job) {
    const { id, job_number: number, title } = row.job;
    return {
      kind: 'job',
      id,
      label: number ? `${number} · ${title}` : title,
      href: jobDetailHref({ id, jobNumber: number }),
    };
  }
  if (row.project) {
    const { id, project_number: number, name } = row.project;
    return {
      kind: 'project',
      id,
      label: number ? `${number} · ${name}` : name,
      href: projectDetailHref({ id, projectNumber: number }),
    };
  }
  if (row.location)
    return {
      kind: 'location',
      id: row.location.id,
      label: row.location.name,
      href: '/inventar?tab=locations',
    };
  return null;
}

/** Narrows an organization's orders to the state and supplier of the filter. */
function orderListQuery<Query extends { eq: (column: string, value: string) => Query }>(
  query: Query,
  filter: PurchaseOrderFilter,
): Query {
  let scoped = query;
  if (filter.orderState !== 'all') scoped = scoped.eq('state', filter.orderState);
  if (filter.supplier !== 'all') scoped = scoped.eq('supplier_id', filter.supplier);
  return scoped;
}

/**
 * One page of the organization's orders, newest first, by state and supplier.
 * A page past the end, as after a cancellation elsewhere shrank a filter,
 * answers no rows with the total, so the pagination leads back.
 */
export async function readPurchaseOrderPage(
  filter: PurchaseOrderFilter,
  page: number,
): Promise<ActionResult<{ orders: PurchaseOrderPage }>> {
  const auth = await resolveManagerContext();
  if (!auth.success) return auth;
  const admin = createSupabaseAdminClient();
  const from = (page - 1) * LIST_PAGE_SIZE;
  const { data, error, count } = await orderListQuery(
    admin
      .from('inventory_purchase_orders')
      .select(ORDER_LIST_COLUMNS, { count: 'exact' })
      .eq('organization_id', auth.context.orgId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, from + LIST_PAGE_SIZE - 1),
    filter,
  );
  if (error?.code === RANGE_NOT_SATISFIABLE) {
    const counted = await orderListQuery(
      // One row, never `head: true`: an answer without a body names no error.
      admin
        .from('inventory_purchase_orders')
        .select('id', { count: 'exact' })
        .eq('organization_id', auth.context.orgId)
        .limit(1),
      filter,
    );
    if (!counted.error && counted.count !== null)
      return { success: true, orders: { status: 'loaded', rows: [], total: counted.count } };
    logError('readPurchaseOrderPage: count failed', counted.error);
    return { success: true, orders: { status: 'failed' } };
  }
  if (error) {
    logError('readPurchaseOrderPage: read failed', error);
    return { success: true, orders: { status: 'failed' } };
  }
  const rows = data.flatMap((row) => {
    const state = toPurchaseOrderState(row.state);
    const target = toTarget(row);
    if (!state || !target || !row.supplier) return [];
    return [
      {
        id: row.id,
        state,
        supplierName: row.supplier.name,
        supplierOrderNumber: row.supplier_order_number,
        kommission: row.kommission,
        target,
        lineCount: row.lines[0]?.count ?? 0,
        createdAt: row.created_at,
      },
    ];
  });
  if (rows.length !== data.length) {
    logError('readPurchaseOrderPage: unexpected row shape');
    return { success: true, orders: { status: 'failed' } };
  }
  return { success: true, orders: { status: 'loaded', rows, total: count ?? rows.length } };
}

/** One order of the caller's organization with its lines, or `order_not_found`. */
export async function readPurchaseOrder(
  rawOrderId: string,
): Promise<ActionResult<{ order: PurchaseOrderDetail }, string>> {
  if (!uuidSchema.safeParse(rawOrderId).success) return { success: false, error: 'order_not_found' };
  const auth = await resolveManagerContext();
  if (!auth.success) return auth;
  return readPurchaseOrderFor(auth.context.orgId, rawOrderId);
}

/**
 * The order page's read for a caller whose organization and Admin or Büro
 * role are already established, such as WerkFlow KI's tool (lib/ai/tools/).
 */
export async function readPurchaseOrderFor(
  orgId: string,
  rawOrderId: string,
): Promise<ActionResult<{ order: PurchaseOrderDetail }, string>> {
  const orderId = uuidSchema.safeParse(rawOrderId);
  if (!orderId.success) return { success: false, error: 'order_not_found' };
  const admin = createSupabaseAdminClient();

  const [orderRead, linesRead] = await Promise.all([
    admin
      .from('inventory_purchase_orders')
      .select(ORDER_COLUMNS)
      .eq('organization_id', orgId)
      .eq('id', orderId.data)
      .maybeSingle(),
    readCompleteRows(
      (from, to) =>
        admin
          .from('inventory_purchase_order_lines')
          .select(ORDER_LINE_COLUMNS)
          .eq('organization_id', orgId)
          .eq('order_id', orderId.data)
          .order('position')
          .range(from, to),
      LIST_ROW_CAP,
    ),
  ]);
  if (orderRead.error || linesRead.error) {
    logError('readPurchaseOrder: read failed', orderRead.error ?? linesRead.error);
    return { success: false, error: 'load_failed' };
  }
  const row = orderRead.data;
  if (!row) return { success: false, error: 'order_not_found' };
  const state = toPurchaseOrderState(row.state);
  const target = toTarget(row);
  const [names, hasRecordedUse, receipts] = await Promise.all([
    readProfileNamesById([row.created_by, row.cancelled_by].flatMap((id) => (id ? [id] : []))),
    readRecordedUse(
      admin,
      orgId,
      linesRead.data.map((line) => line.id),
    ),
    readOrderGoodsReceipts(admin, orgId, row.id),
  ]);
  if (!state || !target || !row.supplier || !names || hasRecordedUse === null || !receipts) {
    logError('readPurchaseOrder: unexpected order shape, or names, use or Lager read failed');
    return { success: false, error: 'load_failed' };
  }
  return {
    success: true,
    order: {
      id: row.id,
      state,
      supplierName: row.supplier.name,
      supplierOrderNumber: row.supplier_order_number,
      kommission: row.kommission,
      target,
      createdAt: row.created_at,
      createdByName: names.get(row.created_by) ?? 'Ehemaliges Mitglied',
      cancelledAt: row.cancelled_at,
      cancelledByName: row.cancelled_by ? (names.get(row.cancelled_by) ?? 'Ehemaliges Mitglied') : null,
      hasRecordedUse,
      lines: linesRead.data.map(toPurchaseOrderLine),
      receipts: receipts.receipts,
      locations: receipts.locations,
    },
  };
}

/**
 * The organization's orders that still take a goods receipt (ordered, not
 * everything arrived) whose lines carry any of the wholesaler's article
 * numbers, each with the numbers it carries. The caller bounds the numbers to
 * one Lieferschein's positions. Null when a read fails.
 */
export async function readReceivableOrdersByArticle(
  orgId: string,
  articleNumbers: readonly string[],
): Promise<Map<string, Set<string>> | null> {
  const admin = createSupabaseAdminClient();
  const lines = await readCompleteRows(
    (from, to) =>
      admin
        .from('inventory_purchase_order_lines')
        .select('id, order_id, supplier_article_number')
        .eq('organization_id', orgId)
        .in('supplier_article_number', [...articleNumbers])
        .order('id')
        .range(from, to),
    LIST_ROW_CAP,
  );
  if (lines.error) {
    logError('readReceivableOrdersByArticle: line read failed', lines.error);
    return null;
  }
  const orders = await readInBatches([...new Set(lines.data.map((line) => line.order_id))], (batch) =>
    admin
      .from('inventory_purchase_orders')
      .select('id')
      .eq('organization_id', orgId)
      .in('id', [...batch])
      .in('state', ['bestellt', 'teilweise_geliefert']),
  );
  if (orders.error) {
    logError('readReceivableOrdersByArticle: order read failed', orders.error);
    return null;
  }
  const receivable = new Map(orders.data.map((order) => [order.id, new Set<string>()]));
  for (const line of lines.data)
    if (line.supplier_article_number) receivable.get(line.order_id)?.add(line.supplier_article_number);
  return receivable;
}

/**
 * Whether material the order's lines planned was used on its job, also when a
 * correction brought it back to 0: the line then stays, so the order cannot be
 * cancelled (remove_job_material_line). Null when the read fails.
 */
async function readRecordedUse(
  admin: AdminClient,
  orgId: string,
  orderLineIds: string[],
): Promise<boolean | null> {
  const { data, error } = await readInBatches(orderLineIds, (batch) =>
    admin
      .from('job_material_lines')
      .select('used_quantity, uses:job_material_use_events(count)')
      .eq('organization_id', orgId)
      .eq('source_kind', 'purchase_order_line')
      .in('source_id', [...batch])
      .neq('status', 'cancelled'),
  );
  if (error) {
    logError('readRecordedUse: read failed', error);
    return null;
  }
  return data.some((line) => toNumber(line.used_quantity) > 0 || (line.uses[0]?.count ?? 0) > 0);
}
