import { randomUUID } from 'node:crypto';
import { rpcArgs } from '../../../lib/supabase/rpc-args';
import { berlinDateAtOffset } from '../../golden/support/date-ownership';
import { createAdminClient } from '../../golden/support/db/shared';
import type { TestWorld } from '../../golden/support/world';
import { workday } from './company/records';
import { prepareLayoutDetails } from './layout-fixtures';
import {
  giveCustomerUsualContact,
  giveUsualWorkingHours,
  linkUsualDocuments,
  planUsualMaterial,
} from './ordinary-job';

// Two, because „Projekt gesamt“ below them repeats each article.
const ARTICLES = ['Kupferrohr 15 mm', 'Pressfitting 15 mm'];
// A title of one line on the phone, and an ordinary number: the world's long one takes lines of its own.
const JOBS = [
  { job_number: 'AUF-2026-0901', title: 'Heizkessel' },
  { job_number: 'AUF-2026-0902', title: 'Heizkreise' },
  { job_number: 'AUF-2026-0903', title: 'Regelung' },
];

/**
 * The office's project page reserves the lines an ordinary project under way fills: three jobs with a date and
 * a person, planned material, three files, a contact and a history. The layout project has one undated job and
 * nothing else, so its page would end far above any real one. It gets no project lead, because the loading page
 * reserves the way to name one. Every role's case shares the world, so a later case finds the rows there.
 */
export async function giveProjectItsUsualRows(world: TestWorld): Promise<void> {
  const { clientId, projectId } = await prepareLayoutDetails(world);
  const server = createAdminClient();
  const { data: project } = await server
    .from('projects')
    .select('site_id, planned_start_date, execution_version')
    .eq('id', projectId)
    .eq('organization_id', world.orgId)
    .single()
    .throwOnError();
  if (!project.site_id) throw new Error('The layout project has no site.');
  if (project.planned_start_date) return;

  const place = { clientId, siteId: project.site_id, projectId };
  const contactId = randomUUID();
  await giveCustomerUsualContact(server, world, { ...place, contactId });
  await planUsualMaterial(server, world, ARTICLES, [{ p_job_id: null, p_project_id: projectId }]);
  await linkUsualDocuments(server, world, [{ project_id: projectId }]);
  await giveUsualWorkingHours(world);
  const { start, end, firstJobId } = await planThreeJobs(world, place);
  await startWork(world, { projectId, version: project.execution_version, firstJobId });
  await server
    .from('projects')
    .update({
      // One line on the phone. The field is optional, and an empty one takes one line too.
      description: 'Die Heizzentrale erneuern.',
      contact_id: contactId,
      planned_start_date: start,
      planned_end_date: end,
    })
    .eq('id', projectId)
    .eq('organization_id', world.orgId)
    .select('id')
    .single()
    .throwOnError();
}

/** The layout's nested job and two more, each on a day of its own more than a week ahead. */
async function planThreeJobs(
  world: TestWorld,
  { clientId, siteId, projectId }: { clientId: string; siteId: string; projectId: string },
): Promise<{ start: string; end: string; firstJobId: string }> {
  const server = createAdminClient();
  let day = berlinDateAtOffset(7);
  const [first, ...others] = JOBS.map((job) => {
    day = workday({ today: day }, 1);
    return { ...job, planned_date: day, planned_time: '08:00' };
  });
  if (!first) throw new Error('The project has no job.');
  const { data: nested } = await server
    .from('jobs')
    .update(first)
    .eq('project_id', projectId)
    .eq('organization_id', world.orgId)
    .select('id')
    .single()
    .throwOnError();
  const { data: added } = await server
    .from('jobs')
    .insert(
      others.map((job) => ({
        ...job,
        organization_id: world.orgId,
        created_by: world.users.admin.id,
        client_id: clientId,
        site_id: siteId,
        project_id: projectId,
      })),
    )
    .select('id')
    .throwOnError();
  await server
    .from('job_assignments')
    .insert(
      added.map(({ id }) => ({
        job_id: id,
        organization_id: world.orgId,
        assigned_by: world.users.admin.id,
        user_id: world.users.employee.id,
      })),
    )
    .throwOnError();
  return { start: first.planned_date, end: day, firstJobId: nested.id };
}

/**
 * The first job is under way and the project follows it, as the loading page expects with „Automatisch
 * abgeleitet“. The office had started the project by hand before, which wrote its history.
 */
async function startWork(
  world: TestWorld,
  { projectId, version, firstJobId }: { projectId: string; version: number; firstJobId: string },
): Promise<void> {
  const server = createAdminClient();
  const actor = { p_organization_id: world.orgId, p_actor_id: world.users.admin.id };
  const start = (p_target_type: 'job' | 'project', p_target_id: string, p_expected_version: number) =>
    server
      .rpc(
        'transition_work_execution',
        rpcArgs('transition_work_execution', {
          ...actor,
          p_target_type,
          p_target_id,
          p_expected_version,
          p_to_state: 'in_progress',
          p_reason: 'Die Baustelle ist eingerichtet.',
          p_override_gates: false,
        }),
      )
      .throwOnError();
  await start('project', projectId, version);
  await server
    .rpc('clear_project_execution_override', {
      ...actor,
      p_project_id: projectId,
      p_expected_version: version + 1,
      p_reason: 'Der Status folgt wieder den Aufträgen.',
    })
    .throwOnError();
  const { data: job } = await server
    .from('jobs')
    .select('execution_version')
    .eq('id', firstJobId)
    .eq('organization_id', world.orgId)
    .single()
    .throwOnError();
  await start('job', firstJobId, job.execution_version);
}
