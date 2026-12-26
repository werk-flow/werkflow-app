import {
  JOB_STATUS_LABELS,
  PROJECT_STATUS_LABELS,
  getEffectiveProjectStatusFromCounts,
  isCancelledByItsJobs,
  type Job,
  type ProjectWithDetails,
} from '@/lib/jobs/types';
import { WORK_EXECUTION_LABELS } from '@/lib/work-lifecycle/types';
import type { StatusPillProps } from '@/components/ui/badge';

/** What `StatusPill` shows for a job: its work state, or the legacy status without one. */
export function jobStatusPill(
  job: Pick<Job, 'status' | 'executionState'>,
): StatusPillProps<'work' | 'job'> & { children: string } {
  return job.executionState
    ? { domain: 'work', state: job.executionState, children: WORK_EXECUTION_LABELS[job.executionState] }
    : { domain: 'job', state: job.status, children: `${JOB_STATUS_LABELS[job.status]} · Altbestand` };
}

/** What `StatusPill` shows for a project: its set work state, its set status, or the one its jobs give it. */
export function projectStatusPill(
  project: ProjectWithDetails,
): StatusPillProps<'work' | 'project'> & { children: string } {
  const state = project.executionStateOverride ?? (isCancelledByItsJobs(project) ? 'cancelled' : null);
  if (state) {
    return { domain: 'work', state, children: WORK_EXECUTION_LABELS[state] };
  }
  const status = project.statusOverride ?? getEffectiveProjectStatusFromCounts(project);
  return {
    domain: 'project',
    state: status,
    children: `${PROJECT_STATUS_LABELS[status]} · ${project.statusOverride ? 'Altbestand' : 'automatisch'}`,
  };
}
