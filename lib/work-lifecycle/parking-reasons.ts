import 'server-only';

import type { JobListPages } from '@/lib/jobs/list-page';
import type { ActionContext } from '@/lib/org/action-context';
import type { AdminClient } from '@/lib/supabase/admin';
import { readInBatches } from '@/lib/supabase/query-batches';
import { WORK_BLOCKER_REASON_LABELS } from './types';

type ParkingReasons = { jobs: Map<string, string>; projects: Map<string, string> };

/** One open parking blocker per target. An empty batch sends no request. */
export async function readParkingReasons(
  admin: AdminClient,
  context: ActionContext,
  entries: JobListPages['parked']['entries'],
): Promise<ParkingReasons | 'load_failed'> {
  const jobs = new Map<string, string>();
  const projects = new Map<string, string>();
  if (!context.isManagerOrAbove || !entries.length) return { jobs, projects };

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
  if (jobRows.error || projectRows.error) return 'load_failed';
  for (const row of jobRows.data)
    if (row.job_id && row.reason) jobs.set(row.job_id, WORK_BLOCKER_REASON_LABELS[row.reason]);
  for (const row of projectRows.data)
    if (row.project_id && row.reason) projects.set(row.project_id, WORK_BLOCKER_REASON_LABELS[row.reason]);
  return { jobs, projects };
}
