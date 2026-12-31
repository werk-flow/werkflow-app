'use client';

import { WorkEditRetry } from '../shared/stale-work-list';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ErrorText } from '@/components/ui/error-text';
import { type Job, type Project, type ProjectWithDetails } from '@/lib/jobs/types';
import type { ClientSelectItem } from '../shared/client-select-with-create';
import { EditProjectFormFields } from './edit-project-form-fields';
import { useEditProjectForm } from './use-edit-project-form';
import { useEditProjectSubmit } from './use-edit-project-submit';

interface EditProjectDialogProps {
  project: ProjectWithDetails;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The project's customer as the page shows it, labelled before the server answers. */
  selectedClient: ClientSelectItem | null;
  jobs: Job[];
  /** `selectedJobIds` is absent when the project's jobs never loaded, so the save left every link as it was. */
  onSuccess?:
    | ((payload: { project: Project; selectedJobIds?: string[] }) => void | Promise<void>)
    | undefined;
}

export function EditProjectDialog({
  project,
  open,
  onOpenChange,
  selectedClient,
  jobs,
  onSuccess,
}: EditProjectDialogProps) {
  const form = useEditProjectForm({ project, open, jobs });
  const { readOnly, handleSubmit } = useEditProjectSubmit({
    project,
    form,
    onOpenChange,
    onSuccess,
  });
  const { isLoading, isLoadingJobs, error, formDisabled } = form;

  return (
    <Dialog open={open} onOpenChange={onOpenChange} pending={isLoading}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Projekt bearbeiten</DialogTitle>
          <DialogDescription>Ändere die Daten des Projekts.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
          <DialogBody className="grid gap-4 py-2">
            <EditProjectFormFields form={form} selectedClient={selectedClient} />

            <ErrorText>{error}</ErrorText>
            <WorkEditRetry />
          </DialogBody>
          <DialogFooter>
            <Button pending={isLoading} type="submit" disabled={readOnly || formDisabled || isLoadingJobs}>
              {isLoading ? 'Wird gespeichert…' : 'Speichern'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
