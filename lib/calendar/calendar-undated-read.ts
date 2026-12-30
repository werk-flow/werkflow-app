import 'server-only';

import { getParkedJobs } from '@/lib/jobs/actions';
import { jobListQuery } from '@/lib/jobs/list-page';
import { readJobListPage } from '@/lib/jobs/list-server';
import { getJobDisplayTitle } from '@/lib/jobs/types';
import { splitEntries } from '@/lib/jobs/unified-list';
import { logError } from '@/lib/logging';
import { resolveActionContext } from '@/lib/org/action-context';

export type UndatedJobs = {
  total: number;
  jobs: { id: string; title: string; customer: string | null; location: string | null }[];
};

/** The office preview uses the active list's own order and total, independent of the visible dates. */
export async function readUndatedJobs(organizationId: string): Promise<UndatedJobs | null> {
  try {
    const auth = await resolveActionContext();
    if (!auth.success || auth.context.orgId !== organizationId || !auth.context.isManagerOrAbove) return null;
    const off = jobListQuery({ enabled: false });
    const page = await readJobListPage(auth.context, {
      active: jobListQuery({ undated: true, entryType: 'jobs', pageSize: 6 }),
      parked: off,
      archived: off,
    });
    if (page === 'load_failed') return null;
    const { entries, total } = page.pagination.pages.active;
    const jobs: UndatedJobs['jobs'] = [];
    for (const entry of entries) {
      const job = page.jobs.find(({ id }) => id === entry.id);
      // The list reads ids and rows separately. A job that changed between them needs a fresh page.
      if (
        entry.type !== 'standalone-job' ||
        !job ||
        job.projectId ||
        job.plannedDate ||
        !splitEntries([{ type: 'standalone-job', job }]).active.length
      )
        return null;
      jobs.push({
        id: job.id,
        title: getJobDisplayTitle(job),
        customer: job.clientId ? (page.clientMap[job.clientId] ?? null) : null,
        location: job.location,
      });
    }
    return { jobs, total };
  } catch (error) {
    logError('kalender.page.undated_read_failed', error);
    return null;
  }
}

/**
 * The Parkplatz and, for a caller that names its organization, the jobs without a date. Each keeps
 * its own outcome: `undated` is null after its read failed and absent when nobody asked for it.
 */
export async function readCalendarQueues({
  organizationId,
}: {
  organizationId?: string | undefined;
}): Promise<Awaited<ReturnType<typeof getParkedJobs>> & { undated: UndatedJobs | null | undefined }> {
  const [parked, undated] = await Promise.all([
    getParkedJobs(),
    organizationId ? readUndatedJobs(organizationId) : undefined,
  ]);
  return { ...parked, undated };
}
