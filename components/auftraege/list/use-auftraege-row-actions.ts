'use client';

import { useCallback } from 'react';

import type { useBanner } from '@/components/ui/banner';
import { useBusyIds } from '@/hooks/use-busy-id';
import type { useLiveAuftraegeData } from '@/hooks/use-live-auftraege-data';
import type { OptimisticList } from '@/hooks/use-optimistic-list';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { deleteJob } from '@/lib/jobs/actions';
import { JOB_DELETE_FAILED_MESSAGE } from '@/lib/jobs/messages';
import type { Job, Project, ProjectWithDetails } from '@/lib/jobs/types';
import { deleteProject } from '@/lib/projects/actions';
import { describeJobDeleteError } from './job-actions-menu';
import { describeProjectDeleteError, PROJECT_DELETE_FAILED_MESSAGE } from './project-actions-menu';
import type { useAuftraegeLocalUpdates } from './use-auftraege-local-updates';

type OptimisticListControls = OptimisticList<unknown>;

type AuftraegeRowActionsOptions = Pick<
  ReturnType<typeof useAuftraegeLocalUpdates>,
  | 'handleJobUpsert'
  | 'handleJobDelete'
  | 'handleProjectUpsert'
  | 'handleProjectDelete'
  | 'handleJobAssignmentsReplace'
> & {
  /** The server props; a change of either list settles the rows edited before it. */
  initialJobs: Job[];
  initialProjects: ProjectWithDetails[];
  setJobs: ReturnType<typeof useLiveAuftraegeData>['setJobs'];
  refreshList: ReturnType<typeof useLiveAuftraegeData>['refreshList'];
  showBanner: ReturnType<typeof useBanner>['showBanner'];
  removeJob: OptimisticListControls['remove'];
  revertJob: OptimisticListControls['revert'];
  removeProject: OptimisticListControls['remove'];
  revertProject: OptimisticListControls['revert'];
};

type AuftraegeRowDeletesOptions = Pick<
  AuftraegeRowActionsOptions,
  | 'showBanner'
  | 'removeJob'
  | 'revertJob'
  | 'removeProject'
  | 'revertProject'
  | 'handleJobDelete'
  | 'handleProjectDelete'
  | 'refreshList'
>;

/** The optimistic row deletes: the row leaves at once and returns when the server refuses. */
function useAuftraegeRowDeletes({
  showBanner,
  removeJob,
  revertJob,
  removeProject,
  revertProject,
  handleJobDelete,
  handleProjectDelete,
  refreshList,
}: AuftraegeRowDeletesOptions) {
  const showError = useCallback((message: string) => showBanner({ variant: 'error', message }), [showBanner]);
  const handleJobDeleteRequested = useCallback(
    async (jobId: string) => {
      removeJob(jobId);
      try {
        const result = await deleteJob(jobId);
        if (!result.success) {
          revertJob(jobId, describeJobDeleteError(result.error), showError);
          return;
        }
        handleJobDelete(jobId);
        showBanner({ variant: 'success', message: 'Auftrag gelöscht.' });
      } catch {
        revertJob(jobId, JOB_DELETE_FAILED_MESSAGE, showError);
      }
    },
    [handleJobDelete, removeJob, revertJob, showBanner, showError],
  );

  const handleProjectDeleteRequested = useCallback(
    async (projectId: string) => {
      removeProject(projectId);
      try {
        const result = await deleteProject(projectId);
        if (!result.success) {
          revertProject(projectId, describeProjectDeleteError(result.error), showError);
          return;
        }
        handleProjectDelete(projectId);
        // Its jobs become entries of their own, on whatever page; the delete's response brings no list.
        refreshList();
        showBanner({ variant: 'success', message: 'Projekt gelöscht.' });
      } catch {
        revertProject(projectId, PROJECT_DELETE_FAILED_MESSAGE, showError);
      }
    },
    [handleProjectDelete, refreshList, removeProject, revertProject, showBanner, showError],
  );

  return { handleJobDeleteRequested, handleProjectDeleteRequested };
}

/** Optimistic delete and settle-after-edit for the rows of the Aufträge list. */
export function useAuftraegeRowActions({
  initialJobs,
  initialProjects,
  setJobs,
  refreshList,
  showBanner,
  removeJob,
  revertJob,
  removeProject,
  revertProject,
  handleJobUpsert,
  handleJobDelete,
  handleProjectUpsert,
  handleProjectDelete,
  handleJobAssignmentsReplace,
}: AuftraegeRowActionsOptions) {
  const { busyIds: settlingIds, run: markSettling } = useBusyIds();
  const waitForJobsRefresh = useSettleOnChange(initialJobs);
  const waitForProjectsRefresh = useSettleOnChange(initialProjects);

  const { handleJobDeleteRequested, handleProjectDeleteRequested } = useAuftraegeRowDeletes({
    showBanner,
    removeJob,
    revertJob,
    removeProject,
    revertProject,
    handleJobDelete,
    handleProjectDelete,
    refreshList,
  });

  const handleJobEdited = useCallback(
    ({ job, selectedEmployeeIds }: { job: Job; selectedEmployeeIds?: string[] }) => {
      handleJobUpsert(job);
      if (selectedEmployeeIds) {
        handleJobAssignmentsReplace(job.id, selectedEmployeeIds);
      }
      void markSettling(job.id, waitForJobsRefresh);
    },
    [handleJobAssignmentsReplace, handleJobUpsert, markSettling, waitForJobsRefresh],
  );

  const handleProjectEdited = useCallback(
    ({ project, selectedJobIds }: { project: Project; selectedJobIds?: string[] }) => {
      handleProjectUpsert(project);
      void markSettling(project.id, waitForProjectsRefresh);
      if (!selectedJobIds) return;
      setJobs((prev) =>
        prev.map((job) => {
          if (selectedJobIds.includes(job.id)) {
            return {
              ...job,
              projectId: project.id,
              clientId: project.clientId ?? job.clientId,
            };
          }

          if (job.projectId === project.id) {
            return {
              ...job,
              projectId: null,
            };
          }

          return job;
        }),
      );
    },
    [handleProjectUpsert, markSettling, setJobs, waitForProjectsRefresh],
  );

  return {
    settlingIds,
    handleJobDeleteRequested,
    handleProjectDeleteRequested,
    handleJobEdited,
    handleProjectEdited,
  };
}
