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
import { PROJECT_DELETE_HISTORY_MESSAGE, PROJECT_DELETE_MATERIAL_MESSAGE } from '@/lib/jobs/messages';
import { deleteProject } from '@/lib/projects/actions';
import { type Job, type Project, type ProjectWithDetails } from '@/lib/jobs/types';
import { StaleWorkList } from '../shared/stale-work-list';
import { RowActionsMenu } from '@/components/ui/row-actions-menu';
import { rowMenuActions } from './job-actions-menu-items';

// Only Admin and Büro see a row menu. The edit form downloads when one opens,
// so the field worker's cold start never carries it (`lab.field.cold-start`).
const lazyEditProjectDialog = lazyDialog(() =>
  import('../forms/edit-project-dialog').then((mod) => mod.EditProjectDialog),
);

export const PROJECT_DELETE_FAILED_MESSAGE = 'Das Projekt konnte nicht gelöscht werden.';

const PROJECT_DELETE_ERROR_MESSAGES = {
  material_history_exists: PROJECT_DELETE_MATERIAL_MESSAGE,
  work_history_exists: PROJECT_DELETE_HISTORY_MESSAGE,
} satisfies Record<string, string>;

export function describeProjectDeleteError(error: string): string {
  return describeFailure(error, PROJECT_DELETE_ERROR_MESSAGES, PROJECT_DELETE_FAILED_MESSAGE);
}

interface ProjectActionsMenuProps {
  project: ProjectWithDetails;
  detailHref: string;
  /** The customer name the row shows. */
  clientName: string;
  jobs: Job[];
  onProjectUpdated?:
    | ((payload: { project: Project; selectedJobIds?: string[] }) => void | Promise<void>)
    | undefined;
  onProjectDeleted?: ((projectId: string) => void | Promise<void>) | undefined;
  /**
   * Optimistic list mode (feedback canon): the confirm closes at once and the
   * list owns the delete — row removal, server call, rollback, banners.
   * `onProjectDeleted` is not called on that path.
   */
  onDeleteRequested?: ((projectId: string) => void) | undefined;
}

type ProjectDeleteStateInput = Pick<
  ProjectActionsMenuProps,
  'project' | 'onProjectDeleted' | 'onDeleteRequested'
>;

/** The menu's dialog state and the delete, run here or handed to the optimistic list. */
function useProjectActionsMenuState({
  project,
  onProjectDeleted,
  onDeleteRequested,
}: ProjectDeleteStateInput) {
  const router = useRouter();
  const stale = useContext(StaleWorkList) !== null;
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  // Mount the form only for a row someone edits. Keep it mounted after closing
  // so its exit animation and focus return can finish.
  const [showEditDialog, setShowEditDialog] = useState<boolean>();
  const { run: runDelete, isPending: isDeleting } = usePendingTask();
  const [error, setError] = useState<string | null>(null);

  const handleDelete = async () => {
    if (isDeleting || stale) return;
    if (onDeleteRequested) {
      setShowDeleteDialog(false);
      onDeleteRequested(project.id);
      return;
    }
    setError(null);

    await runDelete(async () => {
      try {
        const result = await deleteProject(project.id);

        if (!result.success) {
          setError(describeProjectDeleteError(result.error));
          return;
        }

        setShowDeleteDialog(false);
        if (onProjectDeleted) {
          // The row may stay mounted; the task ends here and releases its menu and a later dialog.
          await onProjectDeleted(project.id);
        } else {
          router.push(`/auftraege?deleted_project=${encodeURIComponent(project.name)}`);
          return untilPageLeaves();
        }
      } catch {
        setError(PROJECT_DELETE_FAILED_MESSAGE);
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

export function ProjectActionsMenu({
  project,
  detailHref,
  clientName,
  jobs,
  onProjectUpdated,
  onProjectDeleted,
  onDeleteRequested,
}: ProjectActionsMenuProps) {
  const {
    router,
    stale,
    showDeleteDialog,
    setShowDeleteDialog,
    showEditDialog,
    setShowEditDialog,
    isDeleting,
    error,
    handleDeleteDialogOpenChange,
    handleDelete,
  } = useProjectActionsMenuState({ project, onProjectDeleted, onDeleteRequested });

  // The trigger shows a spinner while the edit form downloads for this row.
  const editWaiting = lazyEditProjectDialog.useWaiting(showEditDialog === true);

  return (
    <>
      {!stale && (
        <RowActionsMenu
          onOpen={lazyEditProjectDialog.preload}
          disabled={isDeleting || editWaiting}
          actions={rowMenuActions({
            openDetails: () => router.push(detailHref),
            openEdit: () => setShowEditDialog(true),
            openDelete: () => setShowDeleteDialog(true),
          })}
        />
      )}

      <AlertDialog open={showDeleteDialog} pending={isDeleting} onOpenChange={handleDeleteDialogOpenChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Projekt löschen?</AlertDialogTitle>
            <AlertDialogDescription>
              Bist du sicher, dass du das Projekt{' '}
              <span className="font-medium">
                {project.projectNumber ? `${project.projectNumber} – ` : ''}
                {project.name}
              </span>{' '}
              löschen möchtest? Die zugehörigen Aufträge bleiben erhalten, werden aber vom Projekt getrennt.
              Diese Aktion kann nicht rückgängig gemacht werden.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter error={error}>
            <AlertDialogCancel disabled={isDeleting}>Abbrechen</AlertDialogCancel>
            <AlertDialogAction
              disabled={stale}
              onClick={(event) => {
                event.preventDefault();
                void handleDelete();
              }}
              pending={isDeleting}
              variant="destructive"
            >
              {isDeleting ? 'Wird gelöscht…' : 'Löschen'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {showEditDialog !== undefined && (
        <lazyEditProjectDialog.Dialog
          project={project}
          open={showEditDialog}
          onOpenChange={setShowEditDialog}
          selectedClient={project.clientId ? { id: project.clientId, name: clientName } : null}
          jobs={jobs}
          onSuccess={onProjectUpdated}
        />
      )}
    </>
  );
}
