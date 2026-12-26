'use server';

import type { ActionFailure } from '@/lib/action-result';
import { logReadErrors } from '@/lib/data/read-request-cache';
import { z } from '@/lib/zod';
import { uuidSchema } from '@/lib/validation/uuid';
import { authenticateAndAuthorize } from './auth';
import type { ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient, type AdminClient } from '@/lib/supabase/admin';
import { entityIdPageSchema } from './list-page';
import { LIST_PAGE_SIZE } from '@/lib/ui/list-pagination';
import { readCompleteRows, readInBatches, LIST_ROW_CAP } from '@/lib/supabase/query-batches';
import { readParkingReasons } from '@/lib/work-lifecycle/parking-reasons';
import { toJob, type Job } from './types';

export type ProjectJobPageResult =
  | ActionFailure
  | {
      success: true;
      jobs: Job[];
      total: number;
      clientMap: Record<string, string>;
      assignmentMap: Record<string, string[]>;
    };

/** The customers' names of these jobs, and for the office why a parked one waits. */
async function readCustomersAndParkingReasons(
  admin: AdminClient,
  context: ActionContext,
  jobs: { id: string; status: Job['status']; client_id: string | null }[],
) {
  const clientIds = [...new Set(jobs.flatMap((job) => (job.client_id ? [job.client_id] : [])))];
  const parked = jobs.filter((job) => job.status === 'geparkt');
  const [clients, reasons] = await Promise.all([
    readInBatches(clientIds, (ids) =>
      admin
        .from('clients')
        .select('id,name')
        .eq('organization_id', context.orgId)
        .in('id', [...ids]),
    ),
    readParkingReasons(
      admin,
      context,
      parked.map(({ id }) => ({ id, type: 'standalone-job' })),
    ),
  ]);
  return { clients, reasons };
}

export async function getProjectJobPage(input: {
  projectId: string;
  page: number;
}): Promise<ProjectJobPageResult> {
  const parsed = z
    .object({ projectId: uuidSchema, page: z.number().int().min(1).max(1_000_000) })
    .safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return auth;
  const { orgId, userId, isManagerOrAbove } = auth.context;
  const admin = createSupabaseAdminClient();
  const selected = await admin.rpc('list_project_job_page', {
    p_organization_id: orgId,
    p_user_id: userId,
    p_is_manager: isManagerOrAbove,
    p_project_id: parsed.data.projectId,
    p_page: parsed.data.page,
    p_page_size: LIST_PAGE_SIZE,
  });
  const page = entityIdPageSchema.safeParse(selected.data);
  if (selected.error || !page.success) return { success: false, error: 'project_jobs_load_failed' };
  if (!page.data.ids.length)
    return { success: true, jobs: [], total: page.data.total, clientMap: {}, assignmentMap: {} };
  const [jobs, assignments] = await Promise.all([
    readInBatches(page.data.ids, (ids) =>
      admin
        .from('jobs')
        .select('*')
        .eq('organization_id', orgId)
        .eq('project_id', input.projectId)
        .in('id', [...ids]),
    ),
    readInBatches(page.data.ids, (ids) =>
      readCompleteRows(
        (from, to) =>
          admin
            .from('job_assignments')
            .select('job_id,user_id')
            .eq('organization_id', orgId)
            .in('job_id', [...ids])
            .order('id')
            .range(from, to),
        LIST_ROW_CAP,
      ),
    ),
  ]);
  if (jobs.error || assignments.error) {
    logReadErrors('getProjectJobPage: read failed', jobs.error, assignments.error);
    return { success: false, error: 'project_jobs_load_failed' };
  }
  const { clients, reasons } = await readCustomersAndParkingReasons(admin, auth.context, jobs.data);
  if (clients.error) {
    logReadErrors('getProjectJobPage: read failed', clients.error);
    return { success: false, error: 'project_clients_load_failed' };
  }
  if (reasons === 'load_failed') return { success: false, error: 'project_jobs_load_failed' };
  const assignmentMap: Record<string, string[]> = {};
  for (const assignment of assignments.data)
    (assignmentMap[assignment.job_id] ??= []).push(assignment.user_id);
  return {
    success: true,
    total: page.data.total,
    jobs: page.data.ids.flatMap((id) => {
      const job = jobs.data.find((row) => row.id === id);
      const parkingReason = reasons.get(id);
      return job ? [{ ...toJob(job), ...(parkingReason && { parkingReason }) }] : [];
    }),
    assignmentMap,
    clientMap: Object.fromEntries(clients.data.map((client) => [client.id, client.name])),
  };
}
