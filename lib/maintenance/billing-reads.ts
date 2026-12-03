import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import { requireServiceManager } from '@/lib/service-cases/manager-context';
import { LIST_PAGE_SIZE } from '@/lib/ui/list-pagination';
import { billingPageSchema, billingQuerySchema, type MaintenanceBillingPage } from './billing-types';

/** Server search, count and page after the active organization's office check. */
export async function getMaintenanceBillingPage(
  input: unknown,
): Promise<ActionResult<{ page: MaintenanceBillingPage }>> {
  const parsed = billingQuerySchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const context = await requireServiceManager();
  if ('success' in context) return context;
  if (parsed.data.organizationId !== context.organizationId)
    return { success: false, error: 'not_authorized' };
  const result = await context.admin.rpc('read_maintenance_billing_page', {
    p_organization_id: context.organizationId,
    p_search: parsed.data.search,
    p_settled: parsed.data.settled,
    p_page: parsed.data.page,
    p_page_size: LIST_PAGE_SIZE,
    p_include_rows: parsed.data.includeRows,
  });
  const page = billingPageSchema.safeParse(result.data);
  if (result.error || !page.success) {
    logError('getMaintenanceBillingPage: read failed', result.error);
    return { success: false, error: 'load_failed' };
  }
  return { success: true, page: page.data };
}
