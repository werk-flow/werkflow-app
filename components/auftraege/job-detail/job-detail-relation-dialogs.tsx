'use client';

import { useState, type RefObject } from 'react';
import { useRouter } from 'next/navigation';
import { usePendingTask } from '@/hooks/use-server-action';
import { updateJob } from '@/lib/jobs/actions';
import { CHANGED_MEANWHILE } from '@werkflow/copy/action-messages';
import type { JobEntityOption } from '@/lib/jobs/option-types';
import { updateProject } from '@/lib/projects/actions';
import { openedProjectCustomer } from '@/lib/jobs/edit-work-input';
import { openedRelations, type JobWithDetails, type Project } from '@/lib/jobs/types';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import { projectNameOfOption } from '../forms/job-form-options';

// Only Admin and Büro open these two (`lab.field.cold-start`).
const lazyClientDialog = lazyDialog(() =>
  import('../shared/client-assignment-dialog').then((mod) => mod.ClientAssignmentDialog),
);
const lazyProjectDialog = lazyDialog(() =>
  import('./project-assignment-dialog').then((mod) => mod.ProjectAssignmentDialog),
);

/** The project a job page lies in, with the customer that an edit of it compares. */
export type JobParentProject = Pick<
  Project,
  'id' | 'name' | 'projectNumber' | 'clientId' | 'siteId' | 'contactId'
>;

type JobDetailRelationDialogsProps = {
  liveJob: JobWithDetails;
  parentProject: JobParentProject | undefined;
  showClientDialog: boolean;
  setShowClientDialog: (open: boolean) => void;
  showProjectDialog: boolean;
  setShowProjectDialog: (open: boolean) => void;
  applyLiveJobPatch: (updatedJob: Partial<JobWithDetails>) => void;
  // Owned by the page: true while a URL-changing project move is mid-flight.
  suppressRefreshRef: RefObject<boolean>;
};

type SaveJobDetailClientInput = Pick<
  JobDetailRelationDialogsProps,
  'applyLiveJobPatch' | 'setShowClientDialog'
> & {
  openedJob: JobWithDetails;
  openedProject: JobParentProject | undefined;
  clientId: string;
  setClientSaveError: (error: string | null) => void;
};

/** Saves the customer on the parent project, or else on the job; the dialog closes only on success. */
async function saveJobDetailClient({
  clientId,
  openedJob,
  openedProject,
  applyLiveJobPatch,
  setClientSaveError,
  setShowClientDialog,
}: SaveJobDetailClientInput) {
  // The dialog stays open with the failure on any rejected or thrown save.
  try {
    if (openedProject) {
      const result = await updateProject(openedProject.id, {
        clientId,
        expected: openedProjectCustomer(openedProject),
      });
      if (!result.success) {
        setClientSaveError(
          result.error === 'project_changed'
            ? CHANGED_MEANWHILE
            : 'Der Kunde konnte nicht gespeichert werden.',
        );
        return;
      }
    } else {
      const result = await updateJob(openedJob.id, { clientId, expected: openedRelations(openedJob) });
      if (!result.success && result.error !== 'no_changes') {
        setClientSaveError(
          result.error === 'job_changed' ? CHANGED_MEANWHILE : 'Der Kunde konnte nicht gespeichert werden.',
        );
        return;
      }
      if (result.success) {
        // The customer card comes with the rendered route; only a removal is known here.
        applyLiveJobPatch({ ...result.job, ...(result.job.clientId ? {} : { client: null }) });
      }
    }
  } catch {
    setClientSaveError('Der Kunde konnte nicht gespeichert werden.');
    return;
  }
  setShowClientDialog(false);
}

type SaveJobDetailProjectInput = Pick<
  JobDetailRelationDialogsProps,
  'applyLiveJobPatch' | 'suppressRefreshRef' | 'setShowProjectDialog'
> & {
  openedJob: JobWithDetails;
  chosenProject: JobEntityOption;
  setProjectSaveError: (error: string | null) => void;
  replaceRoute: (href: string) => void;
};

/** Moves the job into the chosen project, then follows its new project URL. */
async function saveJobDetailProject({
  chosenProject,
  openedJob,
  applyLiveJobPatch,
  suppressRefreshRef,
  setProjectSaveError,
  setShowProjectDialog,
  replaceRoute,
}: SaveJobDetailProjectInput) {
  suppressRefreshRef.current = true;
  let result: Awaited<ReturnType<typeof updateJob>>;
  try {
    result = await updateJob(openedJob.id, {
      projectId: chosenProject.value,
      expected: { projectId: openedJob.projectId, ...openedRelations(openedJob) },
    });
  } catch {
    suppressRefreshRef.current = false;
    setProjectSaveError('Das Projekt konnte nicht gespeichert werden.');
    return;
  }
  if (!result.success && result.error !== 'no_changes') {
    // The dialog stays open and the failure is visible (no silent close).
    suppressRefreshRef.current = false;
    setProjectSaveError(
      result.error === 'job_changed' ? CHANGED_MEANWHILE : 'Das Projekt konnte nicht gespeichert werden.',
    );
    return;
  }
  setShowProjectDialog(false);

  if (result.success) {
    applyLiveJobPatch({
      ...result.job,
      project:
        result.job.projectId === chosenProject.value
          ? {
              id: chosenProject.value,
              name: projectNameOfOption(chosenProject),
              projectNumber: chosenProject.number ?? null,
            }
          : null,
    });
  }

  const nextJobNumber = result.success ? result.job.jobNumber : openedJob.jobNumber;
  // The dialog only opens for a job without a project and saves a selected one.
  if (!nextJobNumber || !chosenProject.number) {
    // updateJob's response already rendered the route.
    suppressRefreshRef.current = false;
    return;
  }

  replaceRoute(
    `/auftraege/projekt/${encodeURIComponent(chosenProject.number)}/${encodeURIComponent(nextJobNumber)}`,
  );
}

/** The two dialogs that link the job to a customer or a project, with their saves. */
export function JobDetailRelationDialogs({
  liveJob,
  parentProject,
  showClientDialog,
  setShowClientDialog,
  showProjectDialog,
  setShowProjectDialog,
  applyLiveJobPatch,
  suppressRefreshRef,
}: JobDetailRelationDialogsProps) {
  const router = useRouter();
  // Dialog-scoped failures: each stays visible inside its open dialog.
  const [clientSaveError, setClientSaveError] = useState<string | null>(null);
  const [projectSaveError, setProjectSaveError] = useState<string | null>(null);
  const { run: runClientUpdateTask, isPending: isUpdatingClient } = usePendingTask();
  const { run: runProjectUpdateTask, isPending: isUpdatingProject } = usePendingTask();
  // A page refresh while a dialog is open does not replace the relations its save compares.
  const open = showClientDialog || showProjectDialog;
  const [opened, setOpened] = useState({ open, job: liveJob, parentProject });
  if (open !== opened.open) setOpened({ open, job: liveJob, parentProject });

  // updateProject's and updateJob's responses render the route, so no refresh follows a save.
  const handleClientSave = async (clientId: string) => {
    setClientSaveError(null);
    void runClientUpdateTask(() =>
      saveJobDetailClient({
        clientId,
        openedJob: opened.job,
        openedProject: opened.parentProject,
        applyLiveJobPatch,
        setClientSaveError,
        setShowClientDialog,
      }),
    );
  };

  const handleProjectSave = async (chosenProject: JobEntityOption) => {
    setProjectSaveError(null);
    void runProjectUpdateTask(() =>
      saveJobDetailProject({
        chosenProject,
        openedJob: opened.job,
        applyLiveJobPatch,
        suppressRefreshRef,
        setProjectSaveError,
        setShowProjectDialog,
        replaceRoute: (href) => router.replace(href),
      }),
    );
  };

  return (
    <>
      <lazyClientDialog.Dialog
        open={showClientDialog}
        onOpenChange={(open) => {
          setShowClientDialog(open);
          if (!open) setClientSaveError(null);
        }}
        currentClient={opened.job.client}
        title={parentProject?.id ? 'Kunde zum Projekt hinzufügen' : 'Kunde zum Auftrag hinzufügen'}
        isSaving={isUpdatingClient}
        saveError={clientSaveError}
        onSave={handleClientSave}
      />

      <lazyProjectDialog.Dialog
        open={showProjectDialog}
        onOpenChange={(open) => {
          setShowProjectDialog(open);
          if (!open) setProjectSaveError(null);
        }}
        currentProjectId={opened.job.projectId}
        currentClientId={opened.job.clientId}
        title="Projekt zum Auftrag hinzufügen"
        isSaving={isUpdatingProject}
        saveError={projectSaveError}
        onSave={handleProjectSave}
      />
    </>
  );
}
