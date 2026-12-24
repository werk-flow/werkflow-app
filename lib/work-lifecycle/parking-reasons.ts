import 'server-only';
import { logReadErrors } from '@/lib/data/read-request-cache';
import type { JobListPages } from '@/lib/jobs/list-page';
import type { ActionContext } from '@/lib/org/action-context';
import type { AdminClient } from '@/lib/supabase/admin';
import { readInBatches } from '@/lib/supabase/query-batches';
import { WORK_BLOCKER_REASON_LABELS } from './types';

/** The open parking reason by job or project id. An empty batch sends no request. */
export async function readParkingReasons(
  admin: AdminClient,
  context: ActionContext,
  entries: readonly Pick<JobListPages['parked']['entries'][number], 'id' | 'type'>[],
): Promise<Map<string, string> | 'load_failed'> {
  const reasons = new Map<string, string>();
  if (!context.isManagerOrAbove || !entries.length) return reasons;
  const read = (column: 'job_id' | 'project_id', ids: string[]) =>
    readInBatches(ids, (batch) =>
      admin
        .from('work_blockers')
        .select('job_id,project_id,reason')
        .eq('organization_id', context.orgId)
        .eq('kind', 'parking')
        .eq('state', 'open')
        .in(column, [...batch]),
    );
  const idsFor = (type: 'standalone-job' | 'project') =>
    entries.filter((entry) => entry.type === type).map((entry) => entry.id);
  const [jobRows, projectRows] = await Promise.all([
    read('job_id', idsFor('standalone-job')),
    read('project_id', idsFor('project')),
  ]);
  if (jobRows.error || projectRows.error) {
    logReadErrors('readParkingReasons: read failed', jobRows.error, projectRows.error);
    return 'load_failed';
  }
  for (const { job_id, project_id, reason } of [...jobRows.data, ...projectRows.data]) {
    const id = job_id ?? project_id;
    if (id && reason) reasons.set(id, WORK_BLOCKER_REASON_LABELS[reason]);
  }
  return reasons;
}
