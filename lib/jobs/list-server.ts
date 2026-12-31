import 'server-only';
import { readParkingReasons } from '@/lib/work-lifecycle/parking-reasons';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { authenticateAndAuthorize } from './auth';
import {
  JOB_LIST_SECTIONS,
  type JobListPages,
  type JobListQueries,
  type JobListQuery,
  type JobListSection,
} from './list-page';
import { toJob, toProject, type Job, type ProjectRow, type ProjectWithDetails } from './types';
import type { ActionContext } from '@/lib/org/action-context';
import type { AdminClient } from '@/lib/supabase/admin';
import { readInBatches, readCompleteRows, LIST_ROW_CAP } from '@/lib/supabase/query-batches';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

const count = z.number().int().nonnegative();
/** A section's page as `list_job_entries_page` answers it, with the job counts of every entry. */
const sectionPageSchema = z.object({
  entries: z.array(
    z.object({
      id: uuidSchema,
      type: z.enum(['standalone-job', 'project']),
      jobCount: count,
      completedJobCount: count,
      inProgressJobCount: count,
      parkedJobCount: count,
      cancelledJobCount: count,
      interruptedByJobs: z.boolean().default(false),
      assignedUserIds: z.array(uuidSchema),
    }),
  ),
  total: count,
  statusCounts: z.object({
    alle: z.number(),
    not_started: z.number(),
    in_progress: z.number(),
    interrupted: z.number(),
    // Only the office's active section carries it.
    undated: z.number().optional(),
  }),
});
const pagesSchema = z.object({
  active: sectionPageSchema,
  parked: sectionPageSchema,
  archived: sectionPageSchema,
});
type SectionPage = z.infer<typeof sectionPageSchema>;
type JobListEntry = SectionPage['entries'][number];

/** Work with its customer's name. */
const ROW_WITH_CUSTOMER = '*, client:clients(id, name)';

/**
 * The rows of the page's jobs and projects with their customers' names, and
 * the jobs' assignments. A customer of another organization reads as none.
 */
async function readJobListRows(admin: AdminClient, orgId: string, entries: JobListEntry[]) {
  const jobIds = entries.filter((entry) => entry.type === 'standalone-job').map((entry) => entry.id);
  const projectIds = entries.filter((entry) => entry.type === 'project').map((entry) => entry.id);
  const [jobResult, projectResult, assignments] = await Promise.all([
    readInBatches(jobIds, (ids) =>
      admin
        .from('jobs')
        .select(ROW_WITH_CUSTOMER)
        .eq('organization_id', orgId)
        .eq('client.organization_id', orgId)
        .in('id', [...ids]),
    ),
    readInBatches(projectIds, (ids) =>
      admin
        .from('projects')
        .select(ROW_WITH_CUSTOMER)
        .eq('organization_id', orgId)
        .eq('client.organization_id', orgId)
        .in('id', [...ids]),
    ),
    readInBatches(jobIds, (ids) =>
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
  if (jobResult.error || projectResult.error || assignments.error) return 'load_failed';
  return { jobRows: jobResult.data, projectRows: projectResult.data, assignments: assignments.data };
}

/** The page's projects with the job counts the page read carries. */
function listProjects(projectRows: ProjectRow[], entries: JobListEntry[]): ProjectWithDetails[] {
  return projectRows.map((row) => {
    const entry = entries.find((entry) => entry.id === row.id && entry.type === 'project');
    if (!entry) throw new Error('Projekt konnte nicht geladen werden.');
    return {
      ...toProject(row),
      // The rows print the customer's name from `clientMap`.
      client: null,
      jobCount: entry.jobCount,
      // For the release before `cancelledJobCount`, the page read counts the cancelled jobs among the completed
      // ones, and among the parked ones of a project whose other jobs are all parked.
      completedJobCount: entry.completedJobCount - entry.cancelledJobCount,
      inProgressJobCount: entry.inProgressJobCount,
      parkedJobCount:
        entry.parkedJobCount === entry.jobCount
          ? entry.parkedJobCount - entry.cancelledJobCount
          : entry.parkedJobCount,
      cancelledJobCount: entry.cancelledJobCount,
      interruptedByJobs: entry.interruptedByJobs,
    };
  });
}

/** The section without its counts: they would travel once per entry, and `listProjects` hands them on. */
function shownSection({ entries, ...section }: SectionPage): JobListPages[JobListSection] {
  return {
    ...section,
    entries: entries.map(({ id, type, assignedUserIds }) => ({ id, type, assignedUserIds })),
  };
}

type JobListPage = {
  jobs: Job[];
  projects: ProjectWithDetails[];
  jobAssignmentMap: Record<string, string[]>;
  clientMap: Record<string, string>;
  pagination: { queries: JobListQueries; pages: JobListPages };
};

/** The page of `/auftraege` for the signed-in caller; a failed read throws German page text. */
export async function loadJobListPage(
  queries: JobListQueries,
  includeParkingReasons = false,
): Promise<JobListPage> {
  const auth = await authenticateAndAuthorize();
  if (!auth.success) throw new Error('Aufträge konnten nicht geladen werden.');
  const page = await readJobListPage(auth.context, queries, includeParkingReasons);
  if (page === 'load_failed') throw new Error('Aufträge konnten nicht geladen werden.');
  return page;
}

/**
 * The job list for a resolved caller: an employee reads only assigned work,
 * the office everything (`list_job_entries_page`). WerkFlow KI's
 * `auftraege_finden` calls it with the harness's context.
 */
export async function readJobListPage(
  context: ActionContext,
  queries: JobListQueries,
  includeParkingReasons = false,
): Promise<JobListPage | 'load_failed'> {
  const { orgId, userId, isManagerOrAbove } = context;
  const admin = createSupabaseAdminClient();
  const result = await admin.rpc('list_job_entries_page', {
    p_organization_id: orgId,
    p_user_id: userId,
    p_is_manager: isManagerOrAbove,
    p_queries: {
      active: { ...queries.active, workStates: true },
      parked: { ...queries.parked, workStates: true },
      archived: { ...queries.archived, workStates: true },
    },
  });
  if (result.error) return 'load_failed';
  const pages = pagesSchema.parse(result.data);
  const entries = JOB_LIST_SECTIONS.flatMap((section) => pages[section].entries);
  const [rows, reasons] = await Promise.all([
    readJobListRows(admin, orgId, entries),
    readParkingReasons(admin, context, includeParkingReasons ? pages.parked.entries : []),
  ]);
  if (reasons === 'load_failed' || rows === 'load_failed') return 'load_failed';
  const { jobRows, projectRows, assignments } = rows;
  const jobs: Job[] = jobRows.map(toJob);
  const projects = listProjects(projectRows, entries);
  for (const record of [...jobs, ...projects]) {
    const reason = reasons.get(record.id);
    if (reason) record.parkingReason = reason;
  }
  const jobAssignmentMap: Record<string, string[]> = {};
  for (const assignment of assignments) (jobAssignmentMap[assignment.job_id] ??= []).push(assignment.user_id);
  const customers = [...jobRows, ...projectRows].flatMap((row) => (row.client ? [row.client] : []));
  return {
    jobs,
    projects,
    jobAssignmentMap,
    clientMap: Object.fromEntries(customers.map((customer) => [customer.id, customer.name])),
    pagination: {
      queries,
      pages: {
        active: shownSection(pages.active),
        parked: shownSection(pages.parked),
        archived: shownSection(pages.archived),
      },
    },
  };
}

const sectionTotalsSchema = z.record(z.string(), z.object({ total: z.number().int().nonnegative() }));

/**
 * How many entries of `section` match `query` for the caller, counted as
 * `readJobListPage` lists them, without reading a row. WerkFlow KI's start
 * shows these counts.
 */
export async function countJobListEntries(
  context: ActionContext,
  section: JobListSection,
  query: JobListQuery,
): Promise<number | 'load_failed'> {
  const { orgId, userId, isManagerOrAbove } = context;
  const result = await createSupabaseAdminClient().rpc('list_job_entries_page', {
    p_organization_id: orgId,
    p_user_id: userId,
    p_is_manager: isManagerOrAbove,
    p_queries: { [section]: { ...query, enabled: false, workStates: true } },
  });
  if (result.error) return 'load_failed';
  const totals = sectionTotalsSchema.safeParse(result.data);
  return (totals.success ? totals.data[section]?.total : undefined) ?? 'load_failed';
}
