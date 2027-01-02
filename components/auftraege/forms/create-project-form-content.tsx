'use client';

import { Plus } from 'lucide-react';
import type { EmbeddedFormState } from '@/components/shared/form-body';
import { useBanner } from '@/components/ui/banner';
import { describeFailure } from '@werkflow/copy/action-messages';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { updateJob } from '@/lib/jobs/actions';
import { pickedProjectJobs, syncProjectJobLinks } from '@/lib/jobs/project-job-links';
import { createProject, type CreateProjectInput } from '@/lib/projects/actions';
import { type Job, type Project } from '@/lib/jobs/types';
import { useDraftClient, type ClientSelectItem } from '../shared/client-select-with-create';
import { toLocalDateString } from '@/lib/utils';
import {
  CreateProjectFormFields,
  CreateProjectBasicsFields,
  CreateProjectPlanningFields,
} from './create-project-form-fields';
import { useCreateProjectForm, type CreateProjectForm } from './use-create-project-form';
import {
  CREATE_PROJECT_ERROR_MESSAGES,
  projectCreatedBanner,
  type CreateProjectSubmission,
} from './create-project-submission';

interface CreateProjectFormContentProps {
  /** The customer a new project starts with, as the page shows it. */
  defaultClient?: ClientSelectItem | undefined;
  jobs: Job[];
  readOnlyClient?: boolean | undefined;
  onSuccess?: (payload: { project: Project; linkedJobIds: string[] }) => void | Promise<void>;
  /**
   * Deferred submit (feedback canon, create from a dialog): the form hands the
   * validated input over instead of awaiting the server, so the caller closes
   * the dialog at once, shows a pending row, and owns the result.
   */
  onSubmitDeferred?: ((submission: CreateProjectSubmission) => void) | undefined;
  isActive?: boolean | undefined;
}

/** The required-field errors of the create form, keyed by field id. */
function createProjectFieldErrors({ projectNumber, name, description }: CreateProjectForm) {
  return {
    'create-project-number': projectNumber.trim() ? undefined : 'Bitte gib eine Projektnummer ein.',
    'create-project-name':
      name.trim() || description.trim()
        ? undefined
        : 'Bitte gib mindestens einen Titel oder eine Beschreibung ein.',
  };
}

/** The create request of the form's trimmed values; an empty value is left out. */
function buildCreateProjectInput({
  name,
  description,
  templateVersionId,
  clientId,
  siteId,
  contactId,
  projectNumber,
  plannedStartDate,
  plannedEndDate,
}: CreateProjectForm): CreateProjectInput {
  return {
    name: name.trim(),
    ...(description.trim() ? { description: description.trim() } : {}),
    ...(clientId ? { clientId } : {}),
    ...(siteId ? { siteId } : {}),
    ...(contactId ? { contactId } : {}),
    ...(projectNumber.trim() ? { projectNumber: projectNumber.trim() } : {}),
    ...(plannedStartDate ? { plannedStartDate: toLocalDateString(plannedStartDate) } : {}),
    ...(plannedEndDate ? { plannedEndDate: toLocalDateString(plannedEndDate) } : {}),
    ...(templateVersionId ? { templateVersionId } : {}),
  };
}

function useCreateProjectSubmit(
  form: CreateProjectForm,
  onSuccess: CreateProjectFormContentProps['onSuccess'],
  onSubmitDeferred: CreateProjectFormContentProps['onSubmitDeferred'],
) {
  const { showBanner } = useBanner();
  const {
    selectedJobIds,
    runSubmit,
    setError,
    setContentError,
    setProjectNumberError,
    setHasAttemptedSubmit,
    resetForm,
  } = form;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setHasAttemptedSubmit(true);
    setError(null);
    setContentError(null);
    setProjectNumberError(null);

    const fieldErrors = createProjectFieldErrors(form);
    setProjectNumberError(fieldErrors['create-project-number'] ?? null);
    setContentError(fieldErrors['create-project-name'] ?? null);
    if (focusFirstInvalidField(fieldErrors)) return;

    const input = buildCreateProjectInput(form);
    const selected = pickedProjectJobs(selectedJobIds, form.jobSearch.options);

    if (onSubmitDeferred) {
      onSubmitDeferred({ input, selected });
      return;
    }

    await runSubmit(async () => {
      try {
        const result = await createProject(input);

        if (!result.success) {
          const message = describeFailure(result.error, CREATE_PROJECT_ERROR_MESSAGES, 'Unbekannter Fehler');
          if (result.error === 'project_number_required' || result.error === 'project_number_taken') {
            setProjectNumberError(message);
          } else if (result.error === 'name_or_description_required') {
            setContentError(message);
          } else {
            setError(message);
          }
          return;
        }

        const { linkedJobIds, failedJobIds } = await syncProjectJobLinks({
          projectId: result.project.id,
          selected,
          updateJob,
        });
        showBanner(projectCreatedBanner(failedJobIds.length));
        resetForm();
        await onSuccess?.({ project: result.project, linkedJobIds });
      } catch {
        setError('Ein unerwarteter Fehler ist aufgetreten.');
      }
    });
  };

  return handleSubmit;
}

export function useProjectCreation({
  defaultClient,
  jobs,
  readOnlyClient,
  onSuccess,
  onSubmitDeferred,
  isActive = true,
}: CreateProjectFormContentProps) {
  const form = useCreateProjectForm({
    defaultClient,
    jobs,
    readOnlyClient,
    isActive,
  });
  const client = useDraftClient(defaultClient, form.handleClientChange);
  const handleSubmit = useCreateProjectSubmit(form, onSuccess, onSubmitDeferred);
  return {
    kind: 'ready',
    sections: [
      { title: 'Projekt', fields: <CreateProjectBasicsFields form={form} /> },
      {
        title: 'Kunde und Ort',
        fields: <CreateProjectFormFields form={form} client={client} readOnlyClient={readOnlyClient} />,
      },
      { title: 'Planung', fields: <CreateProjectPlanningFields form={form} /> },
    ],
    error: form.error,
    onSubmit: handleSubmit,
    submit: { icon: Plus, label: 'Projekt anlegen', pendingLabel: 'Wird erstellt…', pending: form.isLoading },
  } satisfies EmbeddedFormState;
}
