import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows } from '@/lib/supabase/query-batches';
import 'server-only';
import { getJobContext } from './job-project-access';
import { hydrateJobMaterialLines } from './material-line-reads';
import type { JobMaterialLine } from './types';

export async function readJobMaterialLines(
  context: ActionContext,
  jobId: string,
): Promise<ActionResult<{ lines: JobMaterialLine[] }>> {
  const admin = createSupabaseAdminClient();
  const jobContext = await getJobContext(context, jobId);
  if (!jobContext.success) return jobContext;

  const { data, error } = await readCompleteRows(
    (from, to) =>
      admin
        .from('job_material_lines')
        .select('*')
        .eq('organization_id', context.orgId)
        .eq('job_id', jobId)
        .neq('status', 'cancelled')
        .order('created_at', { ascending: true })
        .order('id')
        .range(from, to),
    LIST_ROW_CAP,
  );

  if (error) {
    logError('Error fetching job material lines:', error);
    return { success: false, error: 'lines_failed' };
  }

  const hydrated = await hydrateJobMaterialLines(admin, context.orgId, data, {
    office: context.isManagerOrAbove,
  });
  if (!hydrated.success) return hydrated;
  const { lines } = hydrated;

  return {
    success: true,
    lines: context.isManagerOrAbove
      ? lines
      : lines.map((line) => ({
          ...line,
          billableQuantity: 0,
          isBillable: false,
          reservations: [],
          reservationShortened: false,
          stockByPlace: [],
        })),
  };
}
