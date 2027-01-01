import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { getMaintenanceCoverageDocuments } from '@/lib/documents/actions';
import { logError } from '@/lib/logging';
import { requireServiceManager, type ServiceManagerContext } from '@/lib/service-cases/manager-context';
import { readSiteContact } from '@/lib/service-cases/site-contact';
import type { Tables } from '@werkflow/database-types';
import { lastListPage, LIST_PAGE_SIZE } from '@/lib/ui/list-pagination';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import type {
  MaintenanceContractDetail,
  MaintenanceContractFiles,
  MaintenanceContractPlanPage,
} from './contract-page';
import { maintenanceCoverageOptionsPageSchema } from './coverage-options';
import { readMaintenanceLookups, readPlanItems, toMaintenanceCoverageFacts } from './workspace-reads';

const contractInput = z.object({
  coverageNumber: z.string().trim().min(1).max(100),
  /** The contract the page shows. Another one with the same number is not found. */
  contractId: uuidSchema.optional(),
});
const detailInput = contractInput.extend({ page: z.number().int().min(1).max(1_000_000) });
const searchInput = z.string().trim().min(2).max(250);
const FAILED = { success: false, error: 'maintenance_load_failed' } as const;

async function contractScope({
  coverageNumber,
  contractId,
}: z.output<typeof contractInput>): Promise<
  ActionResult<{ context: ServiceManagerContext; coverage: Tables<'maintenance_coverages'> }>
> {
  const context = await requireServiceManager();
  if ('success' in context) return context;
  const read = context.admin
    .from('maintenance_coverages')
    .select('*')
    .eq('organization_id', context.organizationId)
    .eq('coverage_number', coverageNumber);
  const coverage = await (contractId ? read.eq('id', contractId) : read).maybeSingle();
  if (coverage.error) {
    logError('contractScope: contract read failed', coverage.error);
    return FAILED;
  }
  if (!coverage.data) return { success: false, error: 'maintenance_coverage_not_found' } as const;
  return { success: true, context, coverage: coverage.data };
}

/** Office-only facts stay independent of the plan region's reads and of the site's contact. No cross-request cache. */
export async function getMaintenanceContractDetail(
  input: unknown,
): Promise<ActionResult<{ detail: MaintenanceContractDetail }>> {
  const parsed = detailInput.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const scope = await contractScope(parsed.data);
  if (!scope.success) return scope;
  const { context, coverage } = scope;
  const [lookups, site] = await Promise.all([
    readMaintenanceLookups(
      context,
      {
        clientIds: [coverage.client_id],
        siteIds: coverage.site_id ? [coverage.site_id] : [],
        equipmentIds: [],
        templateVersionIds: [],
        coverageIds: [],
      },
      false,
    ),
    coverage.site_id ? readSiteContact(context, coverage.client_id, coverage.site_id) : null,
  ]);
  if (!lookups) return FAILED;
  return {
    success: true,
    detail: { coverage: toMaintenanceCoverageFacts(coverage, lookups, getBusinessTodayIso()), site },
  };
}

/** The contract's files. The document read checks the caller and the contract itself again. */
export async function getMaintenanceContractFiles(
  input: unknown,
): Promise<ActionResult<{ files: MaintenanceContractFiles }>> {
  const parsed = contractInput.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const scope = await contractScope(parsed.data);
  if (!scope.success) return scope;
  const coverageId = scope.coverage.id;
  const result = await getMaintenanceCoverageDocuments(coverageId);
  if (!result.success) return result;
  return { success: true, files: { coverageId, documents: result.documents } };
}

function contractPlanRows(context: ServiceManagerContext, coverageId: string, page: number) {
  const from = (page - 1) * LIST_PAGE_SIZE;
  return context.admin
    .from('maintenance_plans')
    .select('*', { count: 'exact' })
    .eq('organization_id', context.organizationId)
    .eq('maintenance_coverage_id', coverageId)
    .order('site_id')
    .order('created_at')
    .order('id')
    .range(from, from + LIST_PAGE_SIZE - 1);
}

/** Recover a stale page after plans are unlinked, preserving genuine read failures. */
export async function getMaintenanceContractPlans(
  input: unknown,
): Promise<ActionResult<{ planPage: MaintenanceContractPlanPage }>> {
  const parsed = detailInput.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const scope = await contractScope(parsed.data);
  if (!scope.success) return scope;
  const { context, coverage } = scope;
  let page = parsed.data.page;
  let plans = await contractPlanRows(context, coverage.id, page);
  if (
    page > 1 &&
    (plans.error?.code === 'PGRST103' ||
      (!plans.error && plans.count !== null && page > lastListPage(plans.count)))
  ) {
    page = 1;
    plans = await contractPlanRows(context, coverage.id, page);
  }
  if (plans.error || plans.count === null) {
    logError('getMaintenanceContractPlans: plans read failed', plans.error ?? 'missing_count');
    return FAILED;
  }
  // No workspace horizon: a distant recorded next date stays visible.
  const projected = await readPlanItems(
    context,
    plans.data,
    '9999-12-31',
    { clientIds: [], siteIds: [] },
    true,
  );
  if (!projected || projected.items.size !== plans.data.length) return FAILED;
  return {
    success: true,
    planPage: {
      plans: [...projected.items.values()],
      total: plans.count,
      page,
      today: getBusinessTodayIso(),
    },
  };
}

/** The same number search and response contract as the assignment picker. */
export async function findMaintenanceContracts(
  input: unknown,
): Promise<ActionResult<{ matches: z.output<typeof maintenanceCoverageOptionsPageSchema> }>> {
  const parsed = searchInput.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const context = await requireServiceManager();
  if ('success' in context) return context;
  const result = await context.admin.rpc('search_coverage_options', {
    p_organization_id: context.organizationId,
    p_search: parsed.data,
    p_offset: 0,
  });
  const page = maintenanceCoverageOptionsPageSchema.safeParse(result.data);
  if (result.error || !page.success) {
    logError('findMaintenanceContracts: search failed', result.error ?? 'malformed_page');
    return FAILED;
  }
  return { success: true, matches: page.data };
}
