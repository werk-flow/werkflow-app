'use client';

import { Plus } from 'lucide-react';

import { RegionLoadError } from '@/components/shared/region-load-error';
import { StaleRegion } from '@/components/shared/stale-region';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { useGroupRead } from '@/hooks/use-group-read';
import type { Job, Project } from '@/lib/jobs/types';
import type { ProjectOfficeFacts } from '@/lib/projects/project-office-facts';
import { jobSectionHeading } from '../shared/job-section-heading';
import { ProjectJobRows } from './project-job-rows';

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
        <RegionLoadError title="Die Mitarbeiterliste konnte nicht geladen werden" className="mb-3">
          Neue Aufträge kannst du anlegen, sobald sie wieder geladen ist.
        </RegionLoadError>
      )}
      {jobs.length === 0 ? (
        <EmptyState
          size="compact"
          title="Noch keine Aufträge in diesem Projekt."
          reason="Ein Projekt bündelt mehrere Aufträge; diesem ist noch keiner zugeordnet."
          nextStep="Ordne Aufträge über „Zuweisen“ zu."
        />
      ) : (
        <StaleRegion {...team.stale}>
          {!team.shown && (
            <RegionLoadError title="Die Zuweisungen konnten nicht geladen werden" className="mb-3" />
          )}
          <ProjectJobRows jobs={jobs} project={project} names={team.shown} />
        </StaleRegion>
      )}
    </div>
  );
}
