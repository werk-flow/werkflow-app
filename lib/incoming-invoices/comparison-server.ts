import 'server-only';

import { tradeUnitCodeTable } from '@/lib/inventory/trade-unit-codes';
import { PURCHASE_ORDER_STATE_LABELS } from '@/lib/inventory/order-schemas';
import { orderOptionSchema, type JobOptionRequest, type JobOptionResult } from '@/lib/jobs/option-types';
import { logError } from '@/lib/logging';
import { resolveActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { formatGermanDate } from '@/lib/utils';
import { uuidSchema } from '@/lib/validation/uuid';
import {
  type SupplierInvoiceComparison,
  type SupplierInvoiceOrders,
  supplierInvoiceComparisonSchema,
  supplierInvoiceOrdersSchema,
} from './comparison-read';

export async function readInvoiceComparison(invoiceId: string): Promise<SupplierInvoiceComparison | null> {
  try {
    const auth = await resolveActionContext();
    const id = uuidSchema.safeParse(invoiceId);
    if (!auth.success || !auth.context.isManagerOrAbove || !id.success) return null;
    const { data, error } = await createSupabaseAdminClient().rpc('get_supplier_invoice_comparison', {
      p_actor_id: auth.context.userId,
      p_organization_id: auth.context.orgId,
      p_supplier_invoice_id: id.data,
      p_unit_codes: tradeUnitCodeTable(),
    });
    const parsed = supplierInvoiceComparisonSchema.safeParse(data);
    if (!error && parsed.success && parsed.data.lines.length) return parsed.data;
    logError('invoice comparison failed', error);
    return null;
  } catch (error) {
    logError('invoice comparison unavailable', error);
    return null;
  }
}

export async function readInvoiceOrderOptions(raw: JobOptionRequest): Promise<JobOptionResult> {
  const auth = await resolveActionContext();
  if (!auth.success) return auth;
  const { context } = auth;
  if (!context.isManagerOrAbove) return { success: false, error: 'not_authorized' };
  const size = 50;
  const parsed = orderOptionSchema.safeParse(raw);
  if (!parsed.success || parsed.data.offset % size) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  if (input.organizationId !== context.orgId) return { success: false, error: 'organization_changed' };
  const { data, error } = await createSupabaseAdminClient().rpc('list_orders_for_supplier_invoice', {
    p_actor_id: context.userId,
    p_organization_id: context.orgId,
    p_supplier_invoice_id: input.supplierInvoiceId,
    p_page: input.offset / size + 1,
    p_page_size: size,
    p_search: input.query,
  });
  const result = supplierInvoiceOrdersSchema.safeParse(data);
  if (error || !result.success) {
    logError('invoice order choices failed', error);
    return { success: false, error: 'options_failed' };
  }
  const { total, rows } = result.data;
  return {
    success: true,
    options: rows.map(invoiceOrderOption),
    selected: [],
    hasMore: input.offset + size < total,
  };
}

function invoiceOrderOption(row: SupplierInvoiceOrders['rows'][number]) {
  const job = [row.job_id && 'Auftrag', row.job_number, row.job_title];
  const project = [row.project_id && 'Projekt', row.project_number, row.project_name];
  return {
    value: row.id,
    label: [row.order_number, formatGermanDate(row.ordered_on), PURCHASE_ORDER_STATE_LABELS[row.state]]
      .filter(Boolean)
      .join(' · '),
    description: [...job, ...project, row.location_name].filter(Boolean).join(' '),
  };
}
