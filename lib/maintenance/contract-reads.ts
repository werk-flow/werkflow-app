import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { getBusinessTodayIso } from '@/lib/date-time/berlin';
import { logError } from '@/lib/logging';
import { requireServiceManager } from '@/lib/service-cases/manager-context';
import { LIST_PAGE_SIZE } from '@/lib/ui/list-pagination';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import type { MaintenanceContractDetail } from './contract-page';
import { readPlanItems, toMaintenanceCoverageItem } from './workspace-reads';

const detailInput = z.object({
  coverageNumber: z.string().trim().min(1).max(100),
  page: z.number().int().min(1).max(1_000_000),
});
const searchInput = z.string().trim().min(2).max(250);
const searchPage = z.object({
  options: z
    .array(
      z.object({
        id: uuidSchema,
        coverageNumber: z.string(),
        reference: z.string().nullable(),
        clientId: uuidSchema,
        siteId: uuidSchema.nullable(),
      }),
    )
    .max(50),
  hasMore: z.boolean(),
});
const FAILED = { success: false, error: 'maintenance_load_failed' } as const;

/** Office-only, read per request: no permission or contract fact is cached. */
export async function getMaintenanceContractDetail(
  input: unknown,
): Promise<ActionResult<{ detail: MaintenanceContractDetail }>> {
  const parsed = detailInput.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const context = await requireServiceManager();
  if ('success' in context) return context;
  const { admin, organizationId } = context;
  const coverage = await admin
    .from('maintenance_coverages')
    .select('*, running_plans:maintenance_plans(count)')
    .eq('organization_id', organizationId)
    .eq('running_plans.status', 'active')
    .is('running_plans.archived_at', null)
    .eq('coverage_number', parsed.data.coverageNumber)
    .maybeSingle();
  if (coverage.error) {
    logError('getMaintenanceContractDetail: contract read failed', coverage.error);
    return FAILED;
  }
  if (!coverage.data) return { success: false, error: 'maintenance_coverage_not_found' };
  const from = (parsed.data.page - 1) * LIST_PAGE_SIZE;
  const plans = await admin
    .from('maintenance_plans')
    .select('*', { count: 'exact' })
    .eq('organization_id', organizationId)
    .eq('maintenance_coverage_id', coverage.data.id)
    .order('site_id')
    .order('created_at')
    .order('id')
    .range(from, from + LIST_PAGE_SIZE - 1);
  if (plans.error || plans.count === null) {
    logError('getMaintenanceContractDetail: plans read failed', plans.error ?? 'missing_count');
    return FAILED;
  }
  // Unlike the workspace, a contract has no planning horizon. Reuse its
  // complete, overflow-checked projections so a distant next date stays visible.
  const projected = await readPlanItems(
    context,
    plans.data,
    '9999-12-31',
    {
      clientIds: [coverage.data.client_id],
      siteIds: coverage.data.site_id ? [coverage.data.site_id] : [],
    },
    true,
  );
  if (!projected || projected.items.size !== plans.data.length) return FAILED;
  const today = getBusinessTodayIso();
  return {
    success: true,
    detail: {
      coverage: toMaintenanceCoverageItem(coverage.data, projected.lookups, today),
      plans: [...projected.items.values()],
      total: plans.count,
      page: parsed.data.page,
      today,
    },
  };
}

/** The contract domain's existing number search, also used by the assignment picker. */
export async function findMaintenanceContracts(
  input: unknown,
): Promise<ActionResult<{ matches: z.output<typeof searchPage> }>> {
  const parsed = searchInput.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const context = await requireServiceManager();
  if ('success' in context) return context;
  const result = await context.admin.rpc('search_coverage_options', {
    p_organization_id: context.organizationId,
    p_search: parsed.data,
    p_offset: 0,
  });
  const page = searchPage.safeParse(result.data);
  if (result.error || !page.success) {
    logError('findMaintenanceContracts: search failed', result.error ?? 'malformed_page');
    return FAILED;
  }
  return { success: true, matches: page.data };
}
