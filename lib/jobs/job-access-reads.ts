import 'server-only';

import type { PostgrestError } from '@supabase/supabase-js';
import { cache } from 'react';
import { loggedRead, memoizeRequestRead } from '@/lib/data/read-request-cache';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { JobSite, JobWithDetails } from './types';

type OrganizationJob = { id: string; project_id: string | null };
type OfficeSite = Pick<JobSite, 'name' | 'accessNotes'>;
type AccessRead<Row> = { data: Row | null; error: PostgrestError | null };

// The two facts every job-scoped reader checks before it reads: the job
// belongs to the caller's organization, and a field worker is assigned to it.
// A field worker's work pack runs about ten such readers in one render, and
// each repeated both reads. memoizeRequestRead shares a read within one React
// render or one GET read scope only, never across requests: a removed
// assignment refuses the next request, and a Server Action outside a render
// reads fresh. A failed read is logged here; the caller maps it to its own
// load failure, never to a refusal.

// What this render's own job read established, keyed by the reader's arguments. React
// keeps the maps for one render; outside a render every call gets new, empty ones.
const establishedAccess = cache(() => ({
  jobs: new Map<string, OrganizationJob>(),
  standaloneOfficeJobs: new Set<string>(),
  assignments: new Map<string, { id: string }>(),
  officeSites: new Map<string, OfficeSite | null>(),
}));

/** A successful office detail read establishes the job and its site, never an assignment. */
export function establishOfficeJob(organizationId: string, job: JobWithDetails): void {
  const { jobs, standaloneOfficeJobs, officeSites } = establishedAccess();
  const key = `${organizationId}/${job.id}`;
  jobs.set(key, { id: job.id, project_id: job.projectId });
  if (job.organizationId === organizationId && job.projectId === null && job.project === null)
    standaloneOfficeJobs.add(key);
  else standaloneOfficeJobs.delete(key);
  const { site } = job;
  if (!job.siteId) officeSites.set(key, null);
  else if (site && site.id === job.siteId && site.organizationId === organizationId)
    officeSites.set(key, { name: site.name, accessNotes: site.accessNotes });
  else officeSites.delete(key);
}

/** Only an office detail read establishes this, never a field assignment. */
export function hasStandaloneOfficeJob(organizationId: string, jobId: string): boolean {
  return establishedAccess().standaloneOfficeJobs.has(`${organizationId}/${jobId}`);
}

/** Null means no site configured. Undefined leaves readiness to read the target itself. */
export function establishedOfficeSite(organizationId: string, jobId: string): OfficeSite | null | undefined {
  return establishedAccess().officeSites.get(`${organizationId}/${jobId}`);
}

/**
 * Hands the rest of this render the job and the caller's assignment to it, both read from the
 * database in this render: the job inside the organization, the assignment from its complete team.
 */
export function establishJobAccess(
  organizationId: string,
  userId: string,
  job: OrganizationJob,
  assignment: { id: string },
): void {
  const { jobs, assignments } = establishedAccess();
  jobs.set(`${organizationId}/${job.id}`, { id: job.id, project_id: job.project_id });
  assignments.set(`${organizationId}/${job.id}/${userId}`, { id: assignment.id });
}

export const readOrganizationJob = memoizeRequestRead(
  async (organizationId: string, jobId: string): Promise<AccessRead<OrganizationJob>> => {
    const established = establishedAccess().jobs.get(`${organizationId}/${jobId}`);
    if (established) return { data: established, error: null };
    return loggedRead(
      'readOrganizationJob: jobs read failed',
      createSupabaseAdminClient()
        .from('jobs')
        .select('id, project_id')
        .eq('id', jobId)
        .eq('organization_id', organizationId)
        .maybeSingle(),
    );
  },
);

export const readJobAssignmentOfUser = memoizeRequestRead(
  async (organizationId: string, jobId: string, userId: string): Promise<AccessRead<{ id: string }>> => {
    const established = establishedAccess().assignments.get(`${organizationId}/${jobId}/${userId}`);
    if (established) return { data: established, error: null };
    return loggedRead(
      'readJobAssignmentOfUser: job_assignments read failed',
      createSupabaseAdminClient()
        .from('job_assignments')
        .select('id')
        .eq('organization_id', organizationId)
        .eq('job_id', jobId)
        .eq('user_id', userId)
        .maybeSingle(),
    );
  },
);
