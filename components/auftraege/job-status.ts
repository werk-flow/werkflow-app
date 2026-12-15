import {
  JOB_STATUS_LABELS,
  PROJECT_STATUS_LABELS,
  getEffectiveProjectStatusFromCounts,
  type Job,
  type ProjectWithDetails,
} from '@/lib/jobs/types';
import { WORK_EXECUTION_LABELS } from '@/lib/work-lifecycle/types';
import type { StatusPillProps } from '@/components/shared/status-pill';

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
  if (project.executionStateOverride) {
    const state = project.executionStateOverride;
    return { domain: 'work', state, children: WORK_EXECUTION_LABELS[state] };
  }
  const state = project.statusOverride ?? getEffectiveProjectStatusFromCounts(project);
  return {
    domain: 'project',
    state,
    children: `${PROJECT_STATUS_LABELS[state]} · ${project.statusOverride ? 'Altbestand' : 'automatisch'}`,
  };
}
