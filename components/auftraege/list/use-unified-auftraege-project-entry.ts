'use client';

import { useActiveJobs } from '@/hooks/use-active-jobs';
import {
  calculateTrafficLightFromCounts,
  progressJobCount,
  type Job,
  type ProjectWithDetails,
} from '@/lib/jobs/types';
import { useProjectJobPage } from './use-project-job-page';

type UnifiedAuftraegeProjectEntryOptions = {
  project: ProjectWithDetails;
  expanded: boolean;
  initialChildJobs: Job[];
  pagedChildren: boolean;
  projectAssignedUserIds: string[] | undefined;
  initialClientMap: Record<string, string>;
  initialAssignmentMap: Record<string, string[]>;
  activeJobIds: Set<string>;
};

/** Child-job page and derived status values shared by a project's table row and its mobile card. */
export function useUnifiedAuftraegeProjectEntry({
  project,
  expanded,
  initialChildJobs,
  pagedChildren,
  projectAssignedUserIds,
  initialClientMap,
  initialAssignmentMap,
  activeJobIds,
}: UnifiedAuftraegeProjectEntryOptions) {
  const { activeProjectIds } = useActiveJobs();
  const childPage = useProjectJobPage(project, expanded, initialChildJobs, pagedChildren);
  const childJobs = childPage.jobs;
  const clientMap = { ...initialClientMap, ...childPage.clientMap };
  const jobAssignmentMap = { ...initialAssignmentMap, ...childPage.assignmentMap };
  const trafficLight = calculateTrafficLightFromCounts(
    project,
    progressJobCount(project),
    project.completedJobCount,
  );

  // A paged child list is one page, never the project's assignee universe.
  const allProjectUserIds =
    projectAssignedUserIds ??
    (pagedChildren ? [] : [...new Set(childJobs.flatMap((j) => jobAssignmentMap[j.id] ?? []))]);
  const hasActiveWork = pagedChildren
    ? activeProjectIds.has(project.id)
    : childJobs.some((j) => activeJobIds.has(j.id));

  return {
    childPage,
    childJobs,
    clientMap,
    jobAssignmentMap,
    trafficLight,
    allProjectUserIds,
    hasActiveWork,
  };
}
