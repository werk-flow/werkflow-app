'use client';

import { jobPriorityMark } from '@/components/auftraege/job-priority';
import { jobStatusPill } from '@/components/auftraege/job-status';
import { RecordRow } from '@/components/shared/record-rows';
import { StatusPill } from '@/components/ui/badge';
import { LiveDot } from '@/components/ui/live-dot';
import { useActiveJobs } from '@/hooks/use-active-jobs';
import { jobDetailHref } from '@/lib/jobs/routes';
import { getJobDisplayTitle, type Job, type Project } from '@/lib/jobs/types';
import type { ProjectOfficeFacts } from '@/lib/projects/project-office-facts';
import { formatGermanDate } from '@/lib/utils';

type ProjectJobRowsProps = {
  jobs: Job[];
  project: Pick<Project, 'id' | 'projectNumber'>;
  /** Each job's team, for the office alone. */
  names?: ProjectOfficeFacts['names'];
};

/** A project's jobs with date and state, each row a link to its job. */
export function ProjectJobRows({ jobs, project, names }: ProjectJobRowsProps) {
  const { activeJobIds } = useActiveJobs();
  return (
    <div className="divide-y">
      {jobs.map((job) => {
        const team = names?.[job.id]?.join(', ');
        return (
          <RecordRow
            key={job.id}
            kind="dated"
            visit
            longTitle
            link={{ href: jobDetailHref(job, project) }}
            // The database keeps a job's date at its first planned visit, so none means no visit is planned.
            date={formatGermanDate(job.plannedDate, { empty: 'Ohne Termin' })}
            {...(job.plannedDate && { time: job.plannedTime?.slice(0, 5) ?? 'Ganztägig' })}
            title={[job.jobNumber, getJobDisplayTitle(job)].filter(Boolean).join(' · ')}
            {...(team && { meta: team })}
            status={
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill {...jobStatusPill(job)} />
                {jobPriorityMark(job.priority)}
                {activeJobIds.has(job.id) && <LiveDot />}
              </div>
            }
          />
        );
      })}
    </div>
  );
}
