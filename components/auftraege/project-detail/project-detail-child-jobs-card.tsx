'use client';
import { useGroupRead } from '@/hooks/use-group-read';
import { StaleRegion } from '@/components/shared/stale-region';
import { RecordRow } from '@/components/shared/record-rows';
import Link from 'next/link';
import { jobSectionHeading } from '../shared/job-section-heading';
import { Plus } from 'lucide-react';
import { StatusPill } from '@/components/ui/badge';
import { LiveDot } from '@/components/ui/live-dot';
import { EmptyState } from '@/components/ui/empty-state';
import { Button } from '@/components/ui/button';
import { ListRow, LIST_ROW_INTERACTIVE_CLASS } from '@/components/ui/list-row';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { useActiveJobs } from '@/hooks/use-active-jobs';
import { getJobDisplayTitle, type Job, type Project } from '@/lib/jobs/types';
import { jobDetailHref } from '@/lib/jobs/routes';
import { cn, formatGermanDate } from '@/lib/utils';
import { jobPriorityMark } from '@/components/auftraege/job-priority';
import { jobStatusPill } from '@/components/auftraege/job-status';

type ProjectDetailChildJobsCardProps = {
  jobs: Job[];
  names?: Record<string, string[]> | null | undefined;
  project: Pick<Project, 'id' | 'projectNumber'>;
  isAdminOrManager: boolean;
  onAssignJobs: () => void;
  onCreateJob?: (() => void) | undefined;
  /** The member read failed: a new job cannot be created until it loads. */
  membersFailed: boolean;
};

export function ProjectDetailChildJobsCard({
  jobs,
  names,
  project,
  isAdminOrManager,
  onAssignJobs,
  onCreateJob,
  membersFailed,
}: ProjectDetailChildJobsCardProps) {
  const team = useGroupRead(names ?? null, project.id);
  const { activeJobIds } = useActiveJobs();
  return (
    <div className={isAdminOrManager ? undefined : 'rounded-lg border bg-card'}>
      {isAdminOrManager ? (
        jobSectionHeading({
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
        })
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
          <h3 className="text-sm font-semibold">
            Deine Aufträge in diesem Projekt <span className="text-muted-foreground">({jobs.length})</span>
          </h3>
        </div>
      )}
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
          nextStep={
            isAdminOrManager ? 'Ordne Aufträge über „Zuweisen“ zu.' : 'Das Büro ordnet die Aufträge zu.'
          }
        />
      ) : (
        <StaleRegion {...team.stale}>
          {isAdminOrManager && !team.shown && (
            <RegionLoadError title="Die Zuweisungen konnten nicht geladen werden" className="mb-3" />
          )}
          <div className={isAdminOrManager ? 'divide-y' : 'space-y-2 p-3'}>
            {jobs.map((job) => {
              const active = activeJobIds.has(job.id);
              if (!isAdminOrManager)
                return <ChildJobRow key={job.id} job={job} project={project} active={active} />;
              return (
                <OfficeChildJobRow
                  key={job.id}
                  job={job}
                  project={project}
                  active={active}
                  team={team.shown?.[job.id]}
                />
              );
            })}
          </div>
        </StaleRegion>
      )}
    </div>
  );
}

type RowProps = { active: boolean; job: Job; project: ProjectDetailChildJobsCardProps['project'] };
function OfficeChildJobRow({ job, project, active, team }: RowProps & { team: string[] | undefined }) {
  const title = [job.jobNumber, getJobDisplayTitle(job)].filter(Boolean).join(' · ');
  const names = team?.join(', ');
  return (
    <Link href={jobDetailHref(job, project)} className={cn('block', LIST_ROW_INTERACTIVE_CLASS)}>
      <RecordRow
        kind="dated"
        date={formatGermanDate(job.plannedDate, { empty: 'Ohne Termin' })}
        {...(job.plannedDate && job.plannedTime && { time: job.plannedTime.slice(0, 5) })}
        title={title}
        {...(names && { meta: names })}
        status={
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill {...jobStatusPill(job)} />
            {jobPriorityMark(job.priority)}
            {active && <LiveDot />}
          </div>
        }
      />
    </Link>
  );
}
function ChildJobRow({ job, project, active }: RowProps) {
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
