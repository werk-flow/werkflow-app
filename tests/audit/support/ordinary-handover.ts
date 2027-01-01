import { randomUUID } from 'node:crypto';
import { createAdminClient } from '../../golden/support/db/shared';
import type { TestWorld } from '../../golden/support/world';
import { layoutNames, prepareLayoutDetails } from './layout-fixtures';
import { linkUsualDocuments } from './ordinary-job';

// Ordinary data, not fitted to the loading page: numbers as an organization has them, `layoutNames`' titles of median
// length and the documents of an ordinary job. If a part still moves, the page or its loading view is wrong.
const JOB_NUMBER = 'AUF-2026-0910';
const NESTED_JOB_NUMBER = 'AUF-2026-0911';
const PROJECT_NUMBER = 'PRJ-2026-0910';

/** Finishes a job as the office does, through the product's own function. Its project follows its jobs. */
async function finishJob(world: TestWorld, id: string): Promise<void> {
  const server = createAdminClient();
  const { data: work } = await server
    .from('jobs')
    .select('execution_version')
    .eq('id', id)
    .eq('organization_id', world.orgId)
    .single()
    .throwOnError();
  let version = work.execution_version;
  for (const state of ['in_progress', 'execution_complete'] as const) {
    const { data } = await server
      .rpc('transition_work_execution', {
        p_organization_id: world.orgId,
        p_actor_id: world.users.admin.id,
        p_target_type: 'job',
        p_target_id: id,
        p_expected_version: version,
        p_to_state: state,
      })
      .single()
      .throwOnError();
    version = data.execution_version;
  }
}

/**
 * Every role's case shares the world, so a later case finds the finished work there. The single job is finished
 * last: one that is not finished comes from a case that failed halfway, and its taken number fails this case too.
 * Returns the single job's id.
 */
async function prepareFinishedWork(world: TestWorld): Promise<string> {
  const { clientId } = await prepareLayoutDetails(world);
  const server = createAdminClient();
  const { data: existing } = await server
    .from('jobs')
    .select('id')
    .eq('organization_id', world.orgId)
    .eq('job_number', JOB_NUMBER)
    .eq('execution_state', 'execution_complete')
    .maybeSingle()
    .throwOnError();
  if (existing) return existing.id;

  const names = layoutNames(world);
  const { data: site } = await server
    .from('client_sites')
    .select('id')
    .eq('organization_id', world.orgId)
    .eq('client_id', clientId)
    .eq('is_primary', true)
    .single()
    .throwOnError();
  const shared = {
    organization_id: world.orgId,
    created_by: world.users.admin.id,
    client_id: clientId,
    site_id: site.id,
  };
  const jobId = randomUUID();
  const nestedJobId = randomUUID();
  const projectId = randomUUID();
  await server
    .from('projects')
    .insert({ ...shared, id: projectId, name: names.project, project_number: PROJECT_NUMBER })
    .throwOnError();
  await server
    .from('jobs')
    .insert([
      { ...shared, id: jobId, title: names.job, job_number: JOB_NUMBER },
      {
        ...shared,
        id: nestedJobId,
        project_id: projectId,
        title: names.nestedJob,
        job_number: NESTED_JOB_NUMBER,
      },
    ])
    .throwOnError();
  await linkUsualDocuments(server, world, [
    { job_id: jobId },
    { job_id: nestedJobId },
    { project_id: projectId },
  ]);
  await finishJob(world, nestedJobId);
  await finishJob(world, jobId);
  return jobId;
}

/**
 * The handover page reserves the review of finished work, which is what the office opens it for. The layout jobs
 * stay unfinished for the job pages in the same world, so a handover case opens finished work of its own.
 * Null for every other route.
 */
export async function finishedHandoverRoute(world: TestWorld, route: string): Promise<string | null> {
  switch (route) {
    case '/auftraege/[jobNumber]/uebergabe':
      await prepareFinishedWork(world);
      return `/auftraege/${JOB_NUMBER}/uebergabe`;
    case '/auftraege/projekt/[projectNumber]/uebergabe':
      await prepareFinishedWork(world);
      return `/auftraege/projekt/${PROJECT_NUMBER}/uebergabe`;
    case '/auftraege/projekt/[projectNumber]/[jobNumber]/uebergabe':
      await prepareFinishedWork(world);
      return `/auftraege/projekt/${PROJECT_NUMBER}/${NESTED_JOB_NUMBER}/uebergabe`;
    case '/auftraege/uebergaben/[targetType]/[targetId]':
      return `/auftraege/uebergaben/auftrag/${await prepareFinishedWork(world)}`;
    default:
      return null;
  }
}
