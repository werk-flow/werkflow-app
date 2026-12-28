'use client';

import { useContext, useState } from 'react';
import { useRouter } from 'next/navigation';

import { lazyDialog } from '@/components/shared/lazy-dialog';
import { untilPageLeaves, usePendingTask } from '@/hooks/use-server-action';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { describeFailure } from '@werkflow/copy/action-messages';
import { deleteJob } from '@/lib/jobs/actions';
import {
  JOB_DELETE_FAILED_MESSAGE,
  JOB_DELETE_HISTORY_MESSAGE,
  JOB_DELETE_MATERIAL_MESSAGE,
  JOB_DELETE_WORK_HISTORY_MESSAGE,
} from '@/lib/jobs/messages';
import { getJobDisplayTitle, type Job, type ProjectWithDetails } from '@/lib/jobs/types';
import { knownProjectOption } from '../forms/job-form-options';
import { StaleWorkList } from '../shared/stale-work-list';
import { RowActionsMenu } from '@/components/ui/row-actions-menu';
import { rowMenuActions } from './job-actions-menu-items';
import type { OrgMemberOption } from '../shared/employee-multi-select';

// Only Admin and Büro see a row menu. The edit form downloads when one opens,
// so the field worker's cold start never carries it (`lab.field.cold-start`).
const lazyEditJobDialog = lazyDialog(() =>
  import('../forms/edit-job-dialog').then((mod) => mod.EditJobDialog),
);

const JOB_DELETE_ERROR_MESSAGES = {
  planning_history_exists: JOB_DELETE_HISTORY_MESSAGE,
  material_history_exists: JOB_DELETE_MATERIAL_MESSAGE,
  work_history_exists: JOB_DELETE_WORK_HISTORY_MESSAGE,
} satisfies Record<string, string>;

export function describeJobDeleteError(error: string): string {
  return describeFailure(error, JOB_DELETE_ERROR_MESSAGES, JOB_DELETE_FAILED_MESSAGE);
}

interface JobActionsMenuProps {
  job: Job;
  detailHref: string;
  /** The customer name the row shows. */
  clientName: string;
  members: OrgMemberOption[];
  /** The job's parent project, when the list shows it. */
  knownProject?: ProjectWithDetails | undefined;
  onJobUpdated?:
    | ((payload: { job: Job; selectedEmployeeIds?: string[] }) => void | Promise<void>)
    | undefined;
  onJobDeleted?: ((jobId: string) => void | Promise<void>) | undefined;
  /**
   * Optimistic list mode (feedback canon): the confirm closes at once and the
   * list owns the delete — row removal, server call, rollback, banners.
   * `onJobDeleted` is not called on that path.
   */
  onDeleteRequested?: ((jobId: string) => void) | undefined;
}

type JobDeleteStateInput = Pick<JobActionsMenuProps, 'job' | 'onJobDeleted' | 'onDeleteRequested'>;

/** The menu's dialog state and the delete, run here or handed to the optimistic list. */
function useJobActionsMenuState({ job, onJobDeleted, onDeleteRequested }: JobDeleteStateInput) {
  const router = useRouter();
  const stale = useContext(StaleWorkList) !== null;
  const displayTitle = getJobDisplayTitle(job);
  // Mount a dialog only for a row someone deletes or edits: a closed one per row costs every list
  // refresh. Keep it mounted after closing so its exit animation and focus return can finish.
  const [showDeleteDialog, setShowDeleteDialog] = useState<boolean>();
  const [showEditDialog, setShowEditDialog] = useState<boolean>();
  const { run: runDelete, isPending: isDeleting } = usePendingTask();
  const [error, setError] = useState<string | null>(null);

  const handleDelete = async () => {
    if (isDeleting || stale) return;
    if (onDeleteRequested) {
      setShowDeleteDialog(false);
      onDeleteRequested(job.id);
      return;
    }
    setError(null);

    await runDelete(async () => {
      try {
        const result = await deleteJob(job.id);

        if (!result.success) {
          setError(describeJobDeleteError(result.error));
          return;
        }

        setShowDeleteDialog(false);
        if (onJobDeleted) {
          // The row may stay mounted; the task ends here and releases its menu and a later dialog.
          await onJobDeleted(job.id);
        } else {
          router.push(`/auftraege?deleted_job=${encodeURIComponent(displayTitle)}`);
          return untilPageLeaves();
        }
      } catch {
        setError(JOB_DELETE_FAILED_MESSAGE);
      }
    });
  };

  const handleDeleteDialogOpenChange = (open: boolean) => {
    setShowDeleteDialog(open);
    if (!open) setError(null);
  };

  return {
    router,
    stale,
    displayTitle,
    showDeleteDialog,
    setShowDeleteDialog,
    showEditDialog,
    setShowEditDialog,
    isDeleting,
    error,
    handleDeleteDialogOpenChange,
    handleDelete,
  };
}

function DeleteJobDialog({
  jobName,
  open,
  stale,
  isDeleting,
  error,
  onOpenChange,
  onDelete,
}: {
  jobName: string;
  open: boolean;
  stale: boolean;
  isDeleting: boolean;
  error: string | null;
  onOpenChange: (open: boolean) => void;
  onDelete: () => void;
}) {
  return (
    <AlertDialog open={open} pending={isDeleting} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Auftrag löschen?</AlertDialogTitle>
          <AlertDialogDescription>
            Bist du sicher, dass du den Auftrag <span className="font-medium">{jobName}</span> löschen
            möchtest? Diese Aktion kann nicht rückgängig gemacht werden.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter error={error}>
          <AlertDialogCancel disabled={isDeleting}>Abbrechen</AlertDialogCancel>
          <AlertDialogAction
            disabled={stale}
            onClick={(event) => {
              event.preventDefault();
              onDelete();
            }}
            pending={isDeleting}
            variant="destructive"
          >
            {isDeleting ? 'Wird gelöscht…' : 'Löschen'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function JobActionsMenu({
  job,
  detailHref,
  clientName,
  members,
  knownProject,
  onJobUpdated,
  onJobDeleted,
  onDeleteRequested,
}: JobActionsMenuProps) {
  const {
    router,
    stale,
    displayTitle,
    showDeleteDialog,
    setShowDeleteDialog,
    showEditDialog,
    setShowEditDialog,
    isDeleting,
    error,
    handleDeleteDialogOpenChange,
    handleDelete,
  } = useJobActionsMenuState({ job, onJobDeleted, onDeleteRequested });

  // The trigger shows a spinner while the edit form downloads for this row.
  const editWaiting = lazyEditJobDialog.useWaiting(showEditDialog === true);

  return (
    <>
      {!stale && (
        <RowActionsMenu
          onOpen={lazyEditJobDialog.preload}
          disabled={isDeleting || editWaiting}
          actions={rowMenuActions({
            openDetails: () => router.push(detailHref),
            openEdit: () => setShowEditDialog(true),
            openDelete: () => setShowDeleteDialog(true),
          })}
        />
      )}

      {showDeleteDialog !== undefined && (
        <DeleteJobDialog
          jobName={`${job.jobNumber ? `${job.jobNumber} – ` : ''}${displayTitle}`}
          open={showDeleteDialog}
          stale={stale}
          isDeleting={isDeleting}
          error={error}
          onOpenChange={handleDeleteDialogOpenChange}
          onDelete={() => void handleDelete()}
        />
      )}

      {showEditDialog !== undefined && (
        <lazyEditJobDialog.Dialog
          job={job}
          open={showEditDialog}
          onOpenChange={setShowEditDialog}
          selectedClient={job.clientId ? { id: job.clientId, name: clientName } : null}
          members={members}
          knownProject={
            knownProject ? knownProjectOption(knownProject, job.clientId ? clientName : null) : undefined
          }
          onSuccess={onJobUpdated}
        />
      )}
    </>
  );
}
