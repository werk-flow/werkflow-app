'use client';

import { ANSWER_LOST, ASSIGNEE_UNAVAILABLE, describeFailure } from '@werkflow/copy/action-messages';
import { useState, type ReactElement } from 'react';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { FormPair } from '@/components/shared/form-body';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { useBanner } from '@/components/ui/banner';
import { DateTimeField } from '@/components/ui/date-time-field';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Textarea } from '@/components/ui/textarea';
import type { CreateAttemptKeys } from '@/hooks/use-payload-attempt-key';
import { useServerAction } from '@/hooks/use-server-action';
import { createCustomerFollowUp } from '@/lib/customer-relationships/actions';
import { parseBerlinDateTimeInput, tomorrowMorningInBerlin } from '@werkflow/domain/berlin';
import type { MaintenanceCatalogs, MaintenanceCoverageItem } from '@/lib/maintenance/types';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { useFocusAfterRetry } from './maintenance-dialog-focus';
import { serviceCaseForm } from './service-case-form-sections';

type CoverageFollowUpDialogProps = {
  /** Kept by the page, so a save repeated after closing the dialog is still the same attempt. */
  attempt: CreateAttemptKeys;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  coverage: MaintenanceCoverageItem;
  currentActorId: string;
  /** Null: the catalog read failed, and the owner field shows the failure. */
  owners: FollowUpOwners | null;
};

/** The follow-up's fields, their errors after a first submit, and the create. */
function useCoverageFollowUpForm({
  attempt,
  onOpenChange,
  coverage,
  currentActorId,
  owners,
}: Omit<CoverageFollowUpDialogProps, 'open'>) {
  const [title, setTitle] = useState(`Wartungsvertrag ${coverage.coverageNumber} prüfen`);
  const [note, setNote] = useState(coverage.operationalNote ?? '');
  const [chosenOwnerId, setOwnerUserId] = useState<string | null>(null);
  // Read again after a failure, the owners bring the same default as in the first read.
  const ownerUserId =
    chosenOwnerId ??
    owners?.find((owner) => owner.userId === currentActorId)?.userId ??
    owners?.[0]?.userId ??
    '';
  const [dueAt, setDueAt] = useState(() => tomorrowMorningInBerlin());
  const [error, setError] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);
  const { showBanner } = useBanner();
  const { run, isPending } = useServerAction(async () => {
    const dueDate = parseBerlinDateTimeInput(dueAt);
    if (!dueDate) return;
    const { clientId } = coverage;
    const input = {
      title,
      note,
      ownerUserId,
      dueAt: dueDate.toISOString(),
      sourceType: 'maintenance_coverage',
      sourceId: coverage.id,
    } as const;
    const payload = JSON.stringify({ clientId, input });
    const key = attempt.keyFor(payload);
    const result = await createCustomerFollowUp(clientId, input, key).catch(() => null);
    if (!result?.success) {
      setError(
        result
          ? describeFailure(
              result.error,
              { owner_not_found: ASSIGNEE_UNAVAILABLE },
              'Die Nachfassaktion konnte nicht angelegt werden.',
            )
          : ANSWER_LOST,
      );
      return;
    }
    attempt.answered(payload);
    onOpenChange(false);
    // The follow-up lives under Aufgaben, not on this page: the banner is the
    // only confirmation the user gets here.
    showBanner({ variant: 'success', message: 'Nachfassaktion wurde angelegt.' });
  });
  const errors = {
    'coverage-follow-up-title': title.trim() ? undefined : 'Bitte gib einen Titel ein.',
    'coverage-follow-up-owner': ownerUserId ? undefined : 'Bitte wähle eine zuständige Person.',
    'coverage-follow-up-due-date': parseBerlinDateTimeInput(dueAt)
      ? undefined
      : 'Bitte gib eine Fälligkeit an.',
  };

  function submit(): void {
    setError(null);
    setAttempted(true);
    if (focusFirstInvalidField(errors)) return;
    void run();
  }

  return {
    title,
    setTitle,
    note,
    setNote,
    ownerUserId,
    setOwnerUserId,
    dueAt,
    setDueAt,
    error,
    isPending,
    titleError: attempted ? errors['coverage-follow-up-title'] : undefined,
    ownerError: attempted ? errors['coverage-follow-up-owner'] : undefined,
    dueError: attempted ? errors['coverage-follow-up-due-date'] : undefined,
    submit,
  };
}

export function MaintenanceCoverageFollowUpDialog({
  attempt,
  open,
  onOpenChange,
  coverage,
  currentActorId,
  owners,
}: CoverageFollowUpDialogProps): ReactElement {
  const form = useCoverageFollowUpForm({ attempt, onOpenChange, coverage, currentActorId, owners });
  const { title, setTitle, note, setNote, dueAt, setDueAt, error, isPending, titleError, dueError } = form;
  useFocusAfterRetry(owners === null, () => document.getElementById('coverage-follow-up-owner'));
  const fields = (
    <>
      <p className="text-sm text-muted-foreground">Quelle: {coverage.coverageNumber}</p>
      <Field density="form" label="Titel" htmlFor="coverage-follow-up-title" required error={titleError}>
        <Input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} />
      </Field>
      <FormPair>
        <FollowUpOwnerField
          owners={owners}
          value={form.ownerUserId}
          onChange={form.setOwnerUserId}
          error={form.ownerError}
        />
        <Field
          density="form"
          label="Fällig am"
          htmlFor="coverage-follow-up-due-date"
          required
          error={dueError}
        >
          <DateTimeField
            idPrefix="coverage-follow-up-due"
            value={dueAt}
            onChange={setDueAt}
            dateAriaLabel="Fälligkeitsdatum"
            invalid={Boolean(dueError)}
          />
        </Field>
      </FormPair>
      <Field density="form" label="Notiz" htmlFor="coverage-follow-up-note">
        <Textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={2000} />
      </Field>
    </>
  );
  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      title="Nachfassaktion anlegen"
      description="Lege einen klaren nächsten Schritt mit Zuständigkeit und genauer Fälligkeit für diesen Wartungsvertrag fest."
      showDescriptionOnPhone
      size="form"
      state={{
        kind: 'form',
        form: serviceCaseForm({
          fields,
          retryField: 'coverage-follow-up-owner',
          onSubmit: form.submit,
          submit: { label: 'Speichern', pending: isPending },
          error,
        }),
      }}
    />
  );
}

type FollowUpOwners = MaintenanceCatalogs['followUpOwners'];

/** The follow-up's owner; a failed catalog read shows in its place with its retry. */
function FollowUpOwnerField({
  owners,
  value,
  onChange,
  error,
}: {
  owners: FollowUpOwners | null;
  value: string;
  onChange: (ownerUserId: string) => void;
  error: string | undefined;
}): ReactElement {
  return (
    <Field
      density="form"
      label="Zuständig"
      htmlFor="coverage-follow-up-owner"
      required
      error={owners ? error : undefined}
    >
      {owners ? (
        <SearchableSelect
          value={value}
          onChange={onChange}
          options={owners.map((owner) => ({ value: owner.userId, label: owner.name }))}
          placeholder="Person wählen"
          searchPlaceholder="Person suchen…"
          emptyMessage="Keine Person gefunden"
        />
      ) : (
        <div id="coverage-follow-up-owner" tabIndex={-1}>
          <RegionLoadError title="Die zuständigen Personen konnten nicht geladen werden" />
        </div>
      )}
    </Field>
  );
}
