'use client';

import { useState, type ReactNode, type RefObject } from 'react';
import type { ReadFailure } from '@/hooks/use-client-read';
import type { JobWithDetails, Project } from '@/lib/jobs/types';
import { lazyQualificationWarningDialog } from '../shared/qualification-warning-dialog-lazy';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import { knownProjectOption } from '../forms/job-form-options';
import type { OrgMemberOption } from '../shared/employee-multi-select';
import { JobDetailRelationDialogs } from './job-detail-relation-dialogs';
import type { JobDetailAssignments } from './use-job-detail-assignments';

// Only Admin and Büro open these dialogs. Each downloads on its opener's intent, so the
// field worker's cold start never carries it (`lab.field.cold-start`).
export const lazyEditJobDialog = lazyDialog(() =>
  import('../forms/edit-job-dialog').then((mod) => mod.EditJobDialog),
);
export const lazyDeleteJobDialog = lazyDialog(() =>
  import('./job-detail-delete-dialog').then((mod) => mod.JobDetailDeleteDialog),
);
export const lazyAssignJobDialog = lazyDialog(() =>
  import('./job-detail-assign-dialog-sections').then((mod) => mod.JobDetailAssignDialog),
);

/** Which of the job page's dialogs is open. */
export function useJobDetailDialogVisibility() {
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [showEditDialog, setShowEditDialog] = useState(false);
  const [showAssignDialog, setShowAssignDialog] = useState(false);
  const [showClientDialog, setShowClientDialog] = useState(false);
  const [showProjectDialog, setShowProjectDialog] = useState(false);
  // No refresh on close: updateJob's response renders the route, and a
  // Realtime refresh deferred while the dialog was open runs once it closes.
  const handleEditDialogOpenChange = (open: boolean) => setShowEditDialog(open);

  return {
    showDeleteDialog,
    setShowDeleteDialog,
    showEditDialog,
    showAssignDialog,
    setShowAssignDialog,
    showClientDialog,
    setShowClientDialog,
    showProjectDialog,
    setShowProjectDialog,
    handleEditDialogOpenChange,
  };
}

type JobDetailContentDialogsProps = {
  dialogs: ReturnType<typeof useJobDetailDialogVisibility>;
  liveJob: JobWithDetails;
  parentProject: Pick<Project, 'id' | 'name' | 'projectNumber'> | undefined;
  projectInfo: Pick<Project, 'id' | 'name' | 'projectNumber'> | null | undefined;
  displayTitle: string;
  members: OrgMemberOption[];
  membersFailure: ReadFailure | null;
  assignment: JobDetailAssignments;
  applyLiveJobPatch: (updatedJob: Partial<JobWithDetails>) => void;
  isDeletingRef: RefObject<boolean>;
  suppressRefreshRef: RefObject<boolean>;
  inlineEditWarningDialog: ReactNode;
};

/** The job page's dialogs: delete, assign, customer and project link, edit and the qualification warnings. */
export function JobDetailContentDialogs({
  dialogs,
  liveJob,
  parentProject,
  projectInfo,
  displayTitle,
  members,
  membersFailure,
  assignment,
  applyLiveJobPatch,
  isDeletingRef,
  suppressRefreshRef,
  inlineEditWarningDialog,
}: JobDetailContentDialogsProps) {
  return (
    <>
      {/* Delete Dialog */}
      <lazyDeleteJobDialog.Dialog
        open={dialogs.showDeleteDialog}
        onOpenChange={dialogs.setShowDeleteDialog}
        jobId={liveJob.id}
        displayTitle={displayTitle}
        projectNumber={projectInfo?.projectNumber}
        isDeletingRef={isDeletingRef}
        suppressRefreshRef={suppressRefreshRef}
      />

      {/* Assign Employee Dialog */}
      <lazyAssignJobDialog.Dialog
        open={dialogs.showAssignDialog}
        onOpenChange={assignment.handleAssignDialogOpenChange}
        assignment={assignment}
        members={members}
        membersFailure={membersFailure}
        assessedForDate={liveJob.plannedDate}
      />

      <JobDetailRelationDialogs
        liveJob={liveJob}
        parentProject={parentProject}
        showClientDialog={dialogs.showClientDialog}
        setShowClientDialog={dialogs.setShowClientDialog}
        showProjectDialog={dialogs.showProjectDialog}
        setShowProjectDialog={dialogs.setShowProjectDialog}
        applyLiveJobPatch={applyLiveJobPatch}
        suppressRefreshRef={suppressRefreshRef}
      />

      <lazyEditJobDialog.Dialog
        job={liveJob}
        open={dialogs.showEditDialog}
        onOpenChange={dialogs.handleEditDialogOpenChange}
        selectedClient={liveJob.client}
        members={members}
        membersFailure={membersFailure}
        knownProject={
          projectInfo && liveJob.projectId === projectInfo.id
            ? knownProjectOption({ ...projectInfo, clientId: liveJob.clientId }, liveJob.client?.name ?? null)
            : undefined
        }
        onSuccess={assignment.handleJobEdited}
      />

      {assignment.qualificationWarning && (
        <lazyQualificationWarningDialog.Dialog
          open
          onOpenChange={(open) => !open && assignment.cancelQualificationWarning()}
          evaluation={assignment.qualificationWarning}
          isSubmitting={assignment.isAssigning || assignment.isQualificationOverrideSaving}
          error={assignment.qualificationOverrideError}
          onCancel={assignment.cancelQualificationWarning}
          onConfirm={assignment.handleQualificationOverride}
        />
      )}
      {assignment.planningWarningDialog}
      {inlineEditWarningDialog}
    </>
  );
}
