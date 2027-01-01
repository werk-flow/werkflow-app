import {
  JOB_STATUS_LABELS,
  PROJECT_STATUS_LABELS,
  effectiveProjectStatus,
  projectStatusByJobs,
  type Job,
  type Project,
  type ProjectStatusByJobs,
  type ProjectWithDetails,
} from '@/lib/jobs/types';
import { WORK_EXECUTION_LABELS } from '@/lib/work-lifecycle/status-labels';
import type { StatusPillProps } from '@/components/ui/badge';

/** What `StatusPill` shows for a job: its work state, or the legacy status without one. */
export function jobStatusPill(
  job: Pick<Job, 'status' | 'executionState'>,
): StatusPillProps<'work' | 'job'> & { children: string } {
  return job.executionState
    ? { domain: 'work', state: job.executionState, children: WORK_EXECUTION_LABELS[job.executionState] }
    : { domain: 'job', state: job.status, children: `${JOB_STATUS_LABELS[job.status]} · Altbestand` };
}

type ProjectStatusPill = StatusPillProps<'work' | 'project'> & { children: string };

/**
 * What `StatusPill` shows for a project: its set work state, its set status, or the one its jobs give it.
 * `withOrigin` joins the status and its source for surfaces that show both in one pill.
 */
export function projectStatusPills(
  project: Pick<Project, 'statusOverride' | 'executionStateOverride'>,
  statusByJobs: ProjectStatusByJobs,
): { word: ProjectStatusPill; origin: string | null; withOrigin: ProjectStatusPill } {
  const status = effectiveProjectStatus(project.statusOverride, statusByJobs);
  if (project.executionStateOverride || status === 'cancelled' || status === 'interrupted') {
    const state = project.executionStateOverride ?? (status === 'interrupted' ? 'interrupted' : 'cancelled');
    const word: ProjectStatusPill = { domain: 'work', state, children: WORK_EXECUTION_LABELS[state] };
    return { word, origin: null, withOrigin: word };
  }
  const word: ProjectStatusPill = {
    domain: 'project',
    state: status,
    children: PROJECT_STATUS_LABELS[status],
  };
  const origin = project.statusOverride ? 'Altbestand' : 'automatisch';
  return { word, origin, withOrigin: { ...word, children: `${word.children} · ${origin}` } };
}

/** The pill of a project in a list, which knows the counts of its jobs. */
export function projectStatusPill(project: ProjectWithDetails): ProjectStatusPill {
  return projectStatusPills(project, projectStatusByJobs(project)).withOrigin;
}
