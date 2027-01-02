'use client';

import { useCallback, useState } from 'react';

import type { useBanner } from '@/components/ui/banner';
import type { OptimisticList } from '@/hooks/use-optimistic-list';
import { useServerAction } from '@/hooks/use-server-action';
import { syncProjectJobLinks } from '@/lib/jobs/project-job-links';
import { createJob, updateJob } from '@/lib/jobs/actions';
import type { Job, ProjectWithDetails } from '@/lib/jobs/types';
import { createProject } from '@/lib/projects/actions';
import type { AssignmentApproval, AssignmentEvaluation } from '@/lib/qualifications/types';
import {
  JOB_NOT_CREATED,
  PROJECT_NOT_CREATED,
  buildJobDraft,
  buildProjectDraft,
  createFailureMessage,
} from './auftraege-list-drafts';
import { CREATE_JOB_ERROR_MESSAGES, type CreateJobSubmission } from '../forms/create-job-submission';
import { isPlanningWarning, type RetryWithPlanningApproval } from '../forms/planning-warning-result';
import {
  CREATE_PROJECT_ERROR_MESSAGES,
  projectCreatedBanner,
  type CreateProjectSubmission,
} from '../forms/create-project-submission';
import type { useAuftraegeLocalUpdates } from './use-auftraege-local-updates';

/** A deferred job create the server answered with a qualification confirm step. */
type JobCreateAwaitingApproval = CreateJobSubmission & {
  tempId: string;
  evaluation: AssignmentEvaluation;
};

type AuftraegeCreateActionsOptions = Pick<
  ReturnType<typeof useAuftraegeLocalUpdates>,
  'handleJobCreated' | 'handleProjectCreated'
> & {
  showBanner: ReturnType<typeof useBanner>['showBanner'];
  insertJob: OptimisticList<Job>['insert'];
  revertJob: OptimisticList<Job>['revert'];
  discardJob: OptimisticList<Job>['discard'];
  insertProject: OptimisticList<ProjectWithDetails>['insert'];
  revertProject: OptimisticList<ProjectWithDetails>['revert'];
  discardProject: OptimisticList<ProjectWithDetails>['discard'];
  /** Lets the counts include the pending row, then the confirmed one under its real id. */
  noteCreate: (tempId: string) => void;
  noteConfirmed: (tempId: string, id: string) => void;
};

type AuftraegeProjectCreateOptions = Pick<
  AuftraegeCreateActionsOptions,
  | 'showBanner'
  | 'insertProject'
  | 'revertProject'
  | 'discardProject'
  | 'handleProjectCreated'
  | 'noteCreate'
  | 'noteConfirmed'
>;

/** The deferred project create: pending row, server call, job links, revert. */
function useAuftraegeProjectCreate({
  showBanner,
  insertProject,
  revertProject,
  discardProject,
  handleProjectCreated,
  noteCreate,
  noteConfirmed,
}: AuftraegeProjectCreateOptions) {
  return useCallback(
    async (submission: CreateProjectSubmission) => {
      const tempId = `pending-project-${crypto.randomUUID()}`;
      const showError = (message: string) => showBanner({ variant: 'error', message });
      insertProject(tempId, buildProjectDraft(tempId, submission.input));
      // Linked jobs stop being entries of their own, and the page may not hold them all.
      if (submission.selected.length === 0) noteCreate(tempId);
      try {
        const result = await createProject(submission.input);
        if (!result.success) {
          revertProject(
            tempId,
            createFailureMessage(CREATE_PROJECT_ERROR_MESSAGES, result.error, PROJECT_NOT_CREATED),
            showError,
          );
          return;
        }
        const { linkedJobIds, failedJobIds } = await syncProjectJobLinks({
          projectId: result.project.id,
          selected: submission.selected,
          updateJob,
        });
        discardProject(tempId);
        noteConfirmed(tempId, result.project.id);
        handleProjectCreated({ project: result.project, linkedJobIds });
        showBanner(projectCreatedBanner(failedJobIds.length));
      } catch {
        revertProject(
          tempId,
          createFailureMessage(CREATE_PROJECT_ERROR_MESSAGES, 'unexpected_error', PROJECT_NOT_CREATED),
          showError,
        );
      }
    },
    [
      handleProjectCreated,
      insertProject,
      revertProject,
      discardProject,
      noteCreate,
      noteConfirmed,
      showBanner,
    ],
  );
}

type JobCreateOutcome = Awaited<ReturnType<typeof createJob>>;

/** The pending row's end after the server answered: created, waiting for a confirm, taken back or refused. */
function settleJobCreate(
  outcome: JobCreateOutcome,
  pending: CreateJobSubmission & { tempId: string },
  {
    setJobCreateAwaitingApproval,
    revertJob,
    discardJob,
    showBanner,
    handleJobCreated,
    noteConfirmed,
  }: Pick<
    AuftraegeCreateActionsOptions,
    'revertJob' | 'discardJob' | 'showBanner' | 'handleJobCreated' | 'noteConfirmed'
  > & {
    setJobCreateAwaitingApproval: (awaiting: JobCreateAwaitingApproval | null) => void;
  },
): void {
  if (
    !outcome.success &&
    (outcome.error === 'qualification_warning' || outcome.error === 'stale_evaluation') &&
    'evaluation' in outcome
  ) {
    // The confirm step runs at list level; the pending row stays until the user decides.
    setJobCreateAwaitingApproval({ ...pending, evaluation: outcome.evaluation });
    return;
  }
  setJobCreateAwaitingApproval(null);
  if (outcome.success) {
    discardJob(pending.tempId);
    noteConfirmed(pending.tempId, outcome.job.id);
    handleJobCreated({ job: outcome.job, assignedUserIds: pending.assignedUserIds });
    showBanner({ variant: 'success', message: 'Auftrag erfolgreich erstellt!' });
  } else if (isPlanningWarning(outcome)) {
    // Taken back in the planning dialog: nothing was created.
    discardJob(pending.tempId);
    showBanner({ variant: 'info', message: JOB_NOT_CREATED });
  } else {
    revertJob(
      pending.tempId,
      createFailureMessage(CREATE_JOB_ERROR_MESSAGES, outcome.error, JOB_NOT_CREATED),
      (message) => showBanner({ variant: 'error', message }),
    );
  }
}

/** Deferred creates from the dialog: pending row, server call, qualification and planning confirms, revert. */
export function useAuftraegeCreateActions({
  showBanner,
  insertJob,
  revertJob,
  discardJob,
  insertProject,
  revertProject,
  discardProject,
  handleJobCreated,
  handleProjectCreated,
  noteCreate,
  noteConfirmed,
}: AuftraegeCreateActionsOptions) {
  const { run: runCreateJob, isPending: isCreatingJob } = useServerAction(createJob);
  const [jobCreateAwaitingApproval, setJobCreateAwaitingApproval] =
    useState<JobCreateAwaitingApproval | null>(null);

  const runJobCreate = useCallback(
    async (
      pending: CreateJobSubmission & { tempId: string },
      approval: AssignmentApproval | null,
      // The planning confirm step, from the lazily loaded create dialogs.
      retryWithPlanningApproval: RetryWithPlanningApproval,
    ) => {
      const settle = (outcome: JobCreateOutcome) =>
        settleJobCreate(outcome, pending, {
          setJobCreateAwaitingApproval,
          revertJob,
          discardJob,
          showBanner,
          handleJobCreated,
          noteConfirmed,
        });
      try {
        settle(
          await retryWithPlanningApproval((planningApproval) =>
            runCreateJob({ ...pending.input, assignmentApproval: approval, planningApproval }),
          ),
        );
      } catch {
        settle({ success: false, error: 'unexpected_error' });
      }
    },
    [handleJobCreated, revertJob, discardJob, noteConfirmed, runCreateJob, showBanner],
  );

  const handleJobSubmit = useCallback(
    (submission: CreateJobSubmission, retryWithPlanningApproval: RetryWithPlanningApproval) => {
      const tempId = `pending-job-${crypto.randomUUID()}`;
      insertJob(tempId, buildJobDraft(tempId, submission.input));
      noteCreate(tempId);
      void runJobCreate({ ...submission, tempId }, null, retryWithPlanningApproval);
    },
    [insertJob, noteCreate, runJobCreate],
  );

  const handleJobCreateCancel = useCallback(() => {
    if (!jobCreateAwaitingApproval) return;
    // Taken back in the confirm step: no failure, so the row leaves without a revert.
    discardJob(jobCreateAwaitingApproval.tempId);
    setJobCreateAwaitingApproval(null);
    showBanner({ variant: 'info', message: JOB_NOT_CREATED });
  }, [jobCreateAwaitingApproval, discardJob, showBanner]);

  const handleProjectSubmit = useAuftraegeProjectCreate({
    showBanner,
    insertProject,
    revertProject,
    discardProject,
    handleProjectCreated,
    noteCreate,
    noteConfirmed,
  });

  return {
    isCreatingJob,
    jobCreateAwaitingApproval,
    runJobCreate,
    handleJobSubmit,
    handleJobCreateCancel,
    handleProjectSubmit,
  };
}
