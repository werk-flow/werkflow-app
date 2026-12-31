'use client';
import Link from 'next/link';
import { StatusPill } from '@/components/ui/badge';
import { LiveDot } from '@/components/ui/live-dot';
import { EmptyState } from '@/components/ui/empty-state';
import { ListRow } from '@/components/ui/list-row';
import { useActiveJobs } from '@/hooks/use-active-jobs';
import { getJobDisplayTitle, type Job, type Project } from '@/lib/jobs/types';
import { jobDetailHref } from '@/lib/jobs/routes';
import { formatGermanDate } from '@/lib/utils';
import { jobPriorityMark } from '@/components/auftraege/job-priority';
import { jobStatusPill } from '@/components/auftraege/job-status';

type ProjectJobRowProps = { job: Job; project: Pick<Project, 'id' | 'projectNumber'> };

/** The jobs of the project an employee works on. */
export function ProjectDetailChildJobsCard({
  jobs,
  project,
}: {
  jobs: Job[];
  project: ProjectJobRowProps['project'];
}) {
  const { activeJobIds } = useActiveJobs();
  return (
    <div className="rounded-lg border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <h3 className="text-sm font-semibold">
          Deine Aufträge in diesem Projekt <span className="text-muted-foreground">({jobs.length})</span>
        </h3>
      </div>
      {jobs.length === 0 ? (
        <EmptyState
          size="compact"
          className="p-4"
          title="Noch keine Aufträge in diesem Projekt."
          reason="Ein Projekt bündelt mehrere Aufträge; diesem ist noch keiner zugeordnet."
          nextStep="Das Büro ordnet die Aufträge zu."
        />
      ) : (
        <div className="space-y-2 p-3">
          {jobs.map((job) => (
            <ChildJobRow key={job.id} job={job} project={project} active={activeJobIds.has(job.id)} />
          ))}
        </div>
      )}
    </div>
  );
}

function ChildJobRow({ job, project, active }: ProjectJobRowProps & { active: boolean }) {
  const href = jobDetailHref(job, project);

  return (
    <ListRow asChild interactive>
      <Link href={href}>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="tabular-nums text-xs text-muted-foreground">{job.jobNumber}</span>
            <span className="text-sm font-medium inline-flex items-center min-w-0">
              <span className="line-clamp-2 break-words" title={getJobDisplayTitle(job)}>
                {getJobDisplayTitle(job)}
              </span>
              {active && <LiveDot className="ml-2" />}
            </span>
          </div>
          <div className="mt-0.5 flex items-center gap-2">
            <StatusPill {...jobStatusPill(job)} />
            {jobPriorityMark(job.priority)}
            {job.plannedDate && (
              <span className="text-xs text-muted-foreground">
                {formatGermanDate(job.plannedDate, { empty: '—' })}
              </span>
            )}
          </div>
        </div>
      </Link>
    </ListRow>
  );
}
