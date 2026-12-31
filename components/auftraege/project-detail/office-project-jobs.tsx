'use client';

import { Plus } from 'lucide-react';

import { jobPriorityMark } from '@/components/auftraege/job-priority';
import { jobStatusPill } from '@/components/auftraege/job-status';
import { RecordRow } from '@/components/shared/record-rows';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { StaleRegion } from '@/components/shared/stale-region';
import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { LiveDot } from '@/components/ui/live-dot';
import { useActiveJobs } from '@/hooks/use-active-jobs';
import { useGroupRead } from '@/hooks/use-group-read';
import { jobDetailHref } from '@/lib/jobs/routes';
import { getJobDisplayTitle, type Job, type Project } from '@/lib/jobs/types';
import type { ProjectOfficeFacts } from '@/lib/projects/project-office-facts';
import { formatGermanDate } from '@/lib/utils';
import { jobSectionHeading } from '../shared/job-section-heading';

type OfficeProjectJobsProps = {
  jobs: Job[];
  /** Each job's team. Null: the read failed. */
  names: ProjectOfficeFacts['names'];
  project: Pick<Project, 'id' | 'projectNumber'>;
  onAssignJobs: () => void;
  /** Absent while the next step above already offers it, or while the team is unread. */
  onCreateJob: (() => void) | undefined;
  /** The member read failed: a new job cannot be created until it loads. */
  membersFailed: boolean;
};

/** The project's jobs for Admin and Büro, with their teams. */
export function OfficeProjectJobs({
  jobs,
  names,
  project,
  onAssignJobs,
  onCreateJob,
  membersFailed,
}: OfficeProjectJobsProps) {
  const team = useGroupRead(names, project.id);
  const { activeJobIds } = useActiveJobs();
  return (
    <div>
      {jobSectionHeading({
        title: 'Aufträge in diesem Projekt',
        count: jobs.length,
        children: (
          <>
            {onCreateJob && (
              <Button variant="ghost" size="sm" flushStart onClick={onCreateJob}>
                <Plus aria-hidden />
                Auftrag hinzufügen
              </Button>
            )}
            <Button variant="ghost" size="sm" flushStart onClick={onAssignJobs}>
              Zuweisen
            </Button>
          </>
        ),
      })}
      {membersFailed && (
        <RegionLoadError title="Die Mitarbeiterliste konnte nicht geladen werden" className="m-3">
          Neue Aufträge kannst du anlegen, sobald sie wieder geladen ist.
        </RegionLoadError>
      )}
      {jobs.length === 0 ? (
        <EmptyState
          size="compact"
          className="p-4"
          title="Noch keine Aufträge in diesem Projekt."
          reason="Ein Projekt bündelt mehrere Aufträge; diesem ist noch keiner zugeordnet."
          nextStep="Ordne Aufträge über „Zuweisen“ zu."
        />
      ) : (
        <StaleRegion {...team.stale}>
          {!team.shown && (
            <RegionLoadError title="Die Zuweisungen konnten nicht geladen werden" className="mb-3" />
          )}
          <div className="divide-y">
            {jobs.map((job) => (
              <ProjectJobRow
                key={job.id}
                job={job}
                project={project}
                active={activeJobIds.has(job.id)}
                team={team.shown?.[job.id]}
              />
            ))}
          </div>
        </StaleRegion>
      )}
    </div>
  );
}

function ProjectJobRow({
  job,
  project,
  active,
  team,
}: Pick<OfficeProjectJobsProps, 'project'> & { job: Job; active: boolean; team: string[] | undefined }) {
  const names = team?.join(', ');
  return (
    <RecordRow
      kind="dated"
      visit
      longTitle
      link={{ href: jobDetailHref(job, project) }}
      date={formatGermanDate(job.plannedDate, { empty: 'Ohne Termin' })}
      {...(job.plannedDate && { time: job.plannedTime?.slice(0, 5) ?? 'Ganztägig' })}
      title={[job.jobNumber, getJobDisplayTitle(job)].filter(Boolean).join(' · ')}
      {...(names && { meta: names })}
      status={
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill {...jobStatusPill(job)} />
          {jobPriorityMark(job.priority)}
          {active && <LiveDot />}
        </div>
      }
    />
  );
}
