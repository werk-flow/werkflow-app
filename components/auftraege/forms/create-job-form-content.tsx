'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { FormLayout, type EmbeddedFormState } from '@/components/shared/form-layout';
import { useReportPending } from '@/hooks/use-report-pending';
import type { OrgMemberOption } from '../shared/employee-multi-select';
import { QualificationWarningDialog } from '../shared/qualification-warning-dialog';
import type { Job } from '@/lib/jobs/types';
import type { JobEntityOption } from '@/lib/jobs/option-types';
import { useDraftClient, type ClientSelectItem } from '../shared/client-select-with-create';
import type { CalendarEntryDraft } from '@/components/kalender/calendar-entry-draft';
import {
  CreateJobAssignmentFields,
  CreateJobBasicsFields,
  CreateJobPlanningFields,
} from './create-job-form-sections';
import type { CreateJobSubmission } from './create-job-submission';
import { useCreateJobForm } from './use-create-job-form';

export type { CreateJobSubmission };

export interface CreateJobFormContentProps {
  members: OrgMemberOption[];
  initialJobNumber?: string | null | undefined;
  /** The project a new job starts in, as the page shows it. */
  defaultProject?: JobEntityOption | undefined;
  /** The customer a new job starts with, as the page shows it. */
  defaultClient?: ClientSelectItem | undefined;
  defaultEmployeeIds?: string[] | undefined;
  readOnlyClient?: boolean | undefined;
  readOnlyProject?: boolean | undefined;
  defaultDate?: Date | undefined;
  defaultTime?: string | undefined;
  defaultDurationHours?: string | undefined;
  onSuccess?: (payload: { job: Job; assignedUserIds: string[] }) => void | Promise<void>;
  onDraftChange?: ((draft: CalendarEntryDraft | null) => void) | undefined;
  /**
   * Deferred submit (feedback canon, create from a dialog): the form hands the
   * validated input over instead of awaiting the server, so the caller closes
   * the dialog at once and shows a pending row. The caller then owns the
   * result — the qualification confirm step, the banners, the rollback.
   */
  onSubmitDeferred?: ((submission: CreateJobSubmission) => void) | undefined;
  /** Whether the form is active/visible. Controls data-fetching effects. Defaults to true. */
  isActive?: boolean | undefined;
  /** Reports the running create call, so the surrounding dialog stays open until it answers. */
  onPendingChange?: ((pending: boolean) => void) | undefined;
}

export function useJobCreation({
  members,
  readOnlyProject,
  onPendingChange,
  ...formOptions
}: CreateJobFormContentProps) {
  const form = useCreateJobForm(formOptions);
  const { isLoading } = form;
  const client = useDraftClient(formOptions.defaultClient, form.handleClientChange);
  const [teamPending, setTeamPending] = useState(false);

  useReportPending(isLoading, onPendingChange);

  const state = {
    kind: 'ready',
    sections: [
      {
        title: 'Kunde und Ort',
        fields: <CreateJobAssignmentFields form={form} client={client} readOnlyProject={readOnlyProject} />,
      },
      { title: 'Auftrag', fields: <CreateJobBasicsFields form={form} /> },
      {
        title: 'Planung',
        fields: (
          <CreateJobPlanningFields
            form={form}
            members={members}
            onTeamExpansionPendingChange={setTeamPending}
          />
        ),
      },
    ],
    error: form.error,
    onSubmit: form.handleSubmit,
    submit: {
      icon: Plus,
      label: 'Auftrag anlegen',
      pendingLabel: 'Wird erstellt…',
      pending: isLoading,
      ...((teamPending || form.submitDisabled) &&
        !isLoading && {
          blockedReason: teamPending
            ? 'Das Team wird übernommen.'
            : form.isLoadingProjectDefaults
              ? 'Die Projektvorgaben werden geladen.'
              : 'Lade die Projektvorgaben erneut, um den Auftrag anzulegen.',
        }),
    },
  } satisfies EmbeddedFormState;
  const warnings = (
    <>
      <QualificationWarningDialog
        evaluation={form.qualificationWarning}
        isSubmitting={isLoading}
        onCancel={() => form.setQualificationWarning(null)}
        onConfirm={form.submitJob}
      />
      {form.planningWarningDialog}
    </>
  );
  return { state, warnings, teamPending };
}

/** The calendar and the job-only dialog already own their layer. */
export function CreateJobFormContent(props: CreateJobFormContentProps) {
  const { state, warnings } = useJobCreation(props);
  return (
    <>
      <FormLayout dialog={{}} state={state} />
      {warnings}
    </>
  );
}
