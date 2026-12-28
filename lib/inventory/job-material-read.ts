import type { ActionResult } from '@/lib/action-result';
import { memoizeRequestRead } from '@/lib/data/read-request-cache';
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
  const jobContext = await getJobContext(context, jobId);
  if (!jobContext.success) return jobContext;

  return materialForJob(context.orgId, jobId, context.isManagerOrAbove ? 'office' : 'field');
}

// The material section and dispatch readiness read the same lines in a render.
// A Server Action outside a render or GET always reads afresh.
const materialForJob = memoizeRequestRead(loadJobMaterial);

async function loadJobMaterial(
  orgId: string,
  jobId: string,
  view: 'office' | 'field',
): Promise<ActionResult<{ lines: JobMaterialLine[] }>> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await readCompleteRows(
    (from, to) =>
      admin
        .from('job_material_lines')
        .select('*')
        .eq('organization_id', orgId)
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

  const office = view === 'office';
  const hydrated = await hydrateJobMaterialLines(admin, orgId, data, { office });
  if (!hydrated.success) return hydrated;
  const { lines } = hydrated;

  return {
    success: true,
    lines: office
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
