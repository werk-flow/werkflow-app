import { EmptyState } from '@/components/ui/empty-state';
import type { Job, Project } from '@/lib/jobs/types';
import { jobSectionHeading } from '../shared/job-section-heading';
import { ProjectJobRows } from './project-job-rows';

/** The jobs of the project an employee works on. */
export function ProjectDetailChildJobsCard({
  jobs,
  project,
}: {
  jobs: Job[];
  project: Pick<Project, 'id' | 'projectNumber'>;
}) {
  return (
    <section>
      {jobSectionHeading({ title: 'Deine Aufträge in diesem Projekt', count: jobs.length })}
      {jobs.length === 0 ? (
        <EmptyState
          size="compact"
          title="Noch keine Aufträge in diesem Projekt."
          reason="Ein Projekt bündelt mehrere Aufträge; diesem ist noch keiner zugeordnet."
          nextStep="Das Büro ordnet die Aufträge zu."
        />
      ) : (
        <ProjectJobRows jobs={jobs} project={project} />
      )}
    </section>
  );
}
