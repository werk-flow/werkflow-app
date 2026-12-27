'use client';

// P1-12: issuing a dispatch. Shows the honest readiness picture (ok/warning/
// unknown per dimension — unknown is never styled as success) before the
// manager sends the work instruction. Issuing sends NO customer message.

import { useMemo, useState } from 'react';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { ReadinessDimensions } from './dispatch-readiness';
import { SearchableMultiSelect } from '@/components/ui/searchable-select';
import { useClientRead } from '@/hooks/use-client-read';
import { usePlanningOptions } from '@/hooks/use-planning-options';
import { useServerAction } from '@/hooks/use-server-action';
import { Skeleton } from '@/components/ui/skeleton';
import { SectionError } from '@/components/ui/section-error';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { readInBackground } from '@/lib/data/background-read-client';
import { issueDispatch } from '@/lib/dispatch/actions';
import { dispatchErrorMessage } from '@/lib/dispatch/types';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

// A missing recipient shows on the „Empfänger“ field. It is kept in the submit
// error state, so the calendar dialog adds no hook for it.
const RECIPIENT_MISSING_MESSAGE = 'Bitte wähle mindestens eine Person als Empfänger aus.';

type DispatchIssueDialogProps = {
  target: { occurrenceId: string } | { jobId: string };
  /** Preselection for job-targeted dispatches (user ids of job assignees). */
  defaultRecipientUserIds?: string[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onIssued: () => void;
};

/** The dialog's readiness read, its recipient state and the send. */
function useDispatchIssue({ target, defaultRecipientUserIds, onIssued }: DispatchIssueDialogProps) {
  const occurrenceId = 'occurrenceId' in target ? target.occurrenceId : null;
  const jobId = 'jobId' in target ? target.jobId : null;
  const isJobTarget = jobId !== null;
  const readinessCheck = useClientRead({
    read: (signal) =>
      readInBackground(
        'dispatch-readiness',
        'jobId' in target ? { jobId: target.jobId } : { occurrenceId: target.occurrenceId },
        signal,
      ),
    deps: [occurrenceId, jobId],
    failureMessage: (code) => dispatchErrorMessage(code === 'background_read_failed' ? 'load_failed' : code),
  });
  const readiness = readinessCheck.data?.readiness ?? null;
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  // Null until the user changes the recipients; before that the resolved defaults apply.
  const [chosenRecordIds, setSelectedRecordIds] = useState<string[] | null>(null);
  const employeeSearch = usePlanningOptions(
    'employees',
    chosenRecordIds,
    defaultRecipientUserIds ?? [],
    isJobTarget,
  );
  const selectedRecordIds = employeeSearch.selectedIds;
  const { run: runIssue, isPending: isSubmitting } = useServerAction(issueDispatch);
  const [requestId] = useState(() => crypto.randomUUID());

  // Disabled only while readiness loads or the send runs; a missing recipient is a field error.
  const canSubmit = useMemo(
    () => readiness !== null && !isSubmitting && !employeeSearch.resolvingDefaults,
    [readiness, isSubmitting, employeeSearch.resolvingDefaults],
  );
  const recipientMissing = submitError === RECIPIENT_MISSING_MESSAGE && selectedRecordIds.length === 0;

  const handleSubmit = async () => {
    const recipientError = isJobTarget && selectedRecordIds.length === 0 ? RECIPIENT_MISSING_MESSAGE : null;
    setSubmitError(recipientError);
    if (focusFirstInvalidField({ 'dispatch-recipients': recipientError ?? undefined })) return;
    try {
      const result = await runIssue({
        occurrenceId,
        jobId,
        recipientEmployeeRecordIds: isJobTarget ? selectedRecordIds : null,
        note: note.trim() || null,
        requestId,
      });
      if (!result.success) {
        setSubmitError(dispatchErrorMessage(result.error));
        return;
      }
      onIssued();
    } catch {
      setSubmitError(dispatchErrorMessage('unexpected_error'));
    }
  };

  return {
    isJobTarget,
    readinessCheck,
    readiness,
    submitError,
    note,
    setNote,
    setSelectedRecordIds,
    employeeSearch,
    selectedRecordIds,
    isSubmitting,
    canSubmit,
    recipientMissing,
    handleSubmit,
  };
}

function DispatchFields({ form }: { form: ReturnType<typeof useDispatchIssue> }) {
  const {
    isJobTarget,
    readinessCheck,
    readiness,
    submitError,
    note,
    setNote,
    setSelectedRecordIds,
    employeeSearch,
    selectedRecordIds,
    recipientMissing,
  } = form;

  return readinessCheck.failure ? (
    <SectionError failure={readinessCheck.failure} />
  ) : (
    <>
      <ReadinessDimensions dimensions={readiness?.dimensions} />
      {!readiness ? (
        <>
          {isJobTarget && (
            <Field density="form" label="Empfänger">
              <Skeleton className="h-11 md:h-9" />
            </Field>
          )}
          <Field density="form" label="Hinweis (optional)">
            <Skeleton className="min-h-22 w-full md:min-h-18.5" />
          </Field>
        </>
      ) : (
        <>
          {isJobTarget && (
            <Field
              density="form"
              label="Empfänger"
              htmlFor="dispatch-recipients"
              error={recipientMissing ? submitError : employeeSearch.select.loadFailure?.message}
            >
              <SearchableMultiSelect
                {...employeeSearch.select}
                selectedIds={selectedRecordIds}
                onSelectionChange={setSelectedRecordIds}
                placeholder="Empfänger auswählen"
                searchPlaceholder="Mitarbeiter suchen …"
                emptyMessage="Keine Personen verfügbar"
              />
            </Field>
          )}

          <Field density="form" label="Hinweis (optional)" htmlFor="dispatch-note">
            <Textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="z. B. Schlüssel beim Hausmeister abholen"
              maxLength={2000}
            />
          </Field>
        </>
      )}
    </>
  );
}

export function DispatchIssueDialog(props: DispatchIssueDialogProps) {
  const { open, onOpenChange } = props;
  const form = useDispatchIssue(props);
  const { isSubmitting, canSubmit, handleSubmit, recipientMissing, submitError } = form;
  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      title="Einsatz senden"
      description="Die zugewiesenen Personen sehen den Einsatz und bestätigen ihn. Es wird keine Nachricht an Kunden versendet."
      state={{
        kind: 'form',
        cancel: false,
        secondaryAction: { label: 'Abbrechen', onClick: () => onOpenChange(false) },
        form: {
          kind: 'ready',
          sections: [{ fields: <DispatchFields form={form} /> }],
          onSubmit: (event) => {
            event.preventDefault();
            if (canSubmit) void handleSubmit();
          },
          error: recipientMissing ? null : submitError,
          submit: { label: 'Einsatz senden', pending: isSubmitting, disabled: !canSubmit },
        },
      }}
    />
  );
}
