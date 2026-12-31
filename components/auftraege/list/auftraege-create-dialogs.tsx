'use client';
import { WorkPlanningWarning } from '../shared/stale-work-list';

import { PlanningWarningDialog } from '@/components/kalender/planning-warning-dialog';
import { CreateAuftragProjectDialog } from '../forms/create-auftrag-project-dialog';
import type { OrgMemberOption } from '../shared/employee-multi-select';
import { QualificationWarningDialog } from '../shared/qualification-warning-dialog';
import { usePlanningApprovalRetry } from '../forms/use-planning-approval-retry';
import type { useAuftraegeOptimisticList } from './use-auftraege-optimistic-list';

// The form has closed by the time the warning asks, so a warning that failed to download would
// drop the new job: it comes with the form instead.
const loadedPlanningWarning = { load: () => Promise.resolve(), Dialog: PlanningWarningDialog };

type AuftraegeCreateDialogsProps = {
  members: OrgMemberOption[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  list: Pick<
    ReturnType<typeof useAuftraegeOptimisticList>,
    | 'dialogJobs'
    | 'handleJobSubmit'
    | 'handleProjectSubmit'
    | 'jobCreateAwaitingApproval'
    | 'isCreatingJob'
    | 'handleJobCreateCancel'
    | 'runJobCreate'
  >;
};

/** The deferred create dialog and the qualification and planning confirm steps a job create can end in. */
export function AuftraegeCreateDialogs({ members, open, onOpenChange, list }: AuftraegeCreateDialogsProps) {
  const { jobCreateAwaitingApproval, runJobCreate } = list;
  const { retryWithPlanningApproval, planningWarningDialog } =
    usePlanningApprovalRetry(loadedPlanningWarning);

  return (
    <>
      <CreateAuftragProjectDialog
        members={members}
        jobs={list.dialogJobs}
        open={open}
        onOpenChange={onOpenChange}
        onJobSubmit={(submission) => list.handleJobSubmit(submission, retryWithPlanningApproval)}
        onProjectSubmit={list.handleProjectSubmit}
      />
      <QualificationWarningDialog
        evaluation={jobCreateAwaitingApproval?.evaluation ?? null}
        isSubmitting={list.isCreatingJob}
        onCancel={list.handleJobCreateCancel}
        onConfirm={(approval) =>
          jobCreateAwaitingApproval
            ? runJobCreate(jobCreateAwaitingApproval, approval, retryWithPlanningApproval)
            : undefined
        }
      />
      <WorkPlanningWarning>{planningWarningDialog}</WorkPlanningWarning>
    </>
  );
}
