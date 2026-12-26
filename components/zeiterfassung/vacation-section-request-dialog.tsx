'use client';

import { useState } from 'react';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { FormPair } from '@/components/shared/form-pair';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { useServerAction } from '@/hooks/use-server-action';
import { createVacationRequest } from '@/lib/vacation/actions';
import { formatVacationDays } from '@/lib/vacation/balance';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { describeFailure } from '@werkflow/copy/action-messages';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { AbsenceDateField, HalfDayCheckbox } from './absence-form-fields';
import type { OwnAbsenceDialogProps } from './own-absence-dialogs';
import { useVacationDaysPreview } from './use-vacation-section-days-preview';
import { getVacationRequestErrorMessage, REQUEST_ERROR_MESSAGES } from './vacation-section-messages';
import { Spinner } from '@/components/ui/spinner';

const PREVIEW_ERROR_MESSAGES = {
  no_employee_record: REQUEST_ERROR_MESSAGES.no_employee_record,
  not_authenticated: REQUEST_ERROR_MESSAGES.not_authenticated,
  not_a_member: REQUEST_ERROR_MESSAGES.not_a_member,
  outside_request_window: REQUEST_ERROR_MESSAGES.outside_request_window,
  load_failed: 'Die Urlaubstage konnten nicht berechnet werden.',
  unexpected_error: 'Die Urlaubstage konnten nicht berechnet werden.',
} satisfies Record<string, string>;

type VacationRequestDateErrors = {
  start?: string | undefined;
  end?: string | undefined;
};

type VacationDaysPreviewStatusProps = {
  preview: Pick<
    ReturnType<typeof useVacationDaysPreview>,
    'isPreviewing' | 'previewDays' | 'previewError' | 'retryPreview'
  >;
  rangePreviewError: string | null;
};

function VacationDaysPreviewStatus({ preview, rangePreviewError }: VacationDaysPreviewStatusProps) {
  const { isPreviewing, previewDays, previewError, retryPreview } = preview;
  return (
    // The line keeps its height while it counts and while the days are not yet a range.
    <div aria-live="polite" className="min-h-5 text-sm">
      {isPreviewing ? (
        <span className="flex items-center gap-2 text-muted-foreground">
          <Spinner />
          Urlaubstage werden berechnet…
        </span>
      ) : previewDays !== null ? (
        <span data-testid="vacation-days-preview">
          Berechnete Urlaubstage: <strong>{formatVacationDays(previewDays)}</strong>
        </span>
      ) : rangePreviewError ? null : previewError ? (
        <span className="flex items-center justify-between gap-3 text-destructive">
          {describeFailure(
            previewError,
            PREVIEW_ERROR_MESSAGES,
            'Die Urlaubstage konnten nicht berechnet werden.',
          )}
          {(previewError === 'load_failed' || previewError === 'unexpected_error') && (
            <Button type="button" variant="outline" size="sm" onClick={retryPreview}>
              Erneut berechnen
            </Button>
          )}
        </span>
      ) : null}
    </div>
  );
}

/** The start and end errors of a request; an end before the start is the range error. */
function vacationRequestDateErrors(
  startDate: string,
  endDate: string,
): { start: string | undefined; end: string | undefined } {
  const startError = startDate ? undefined : 'Bitte wähle ein Startdatum aus.';
  const endError = !endDate
    ? 'Bitte wähle ein Enddatum aus.'
    : endDate < startDate
      ? REQUEST_ERROR_MESSAGES.invalid_range
      : undefined;
  return { start: startError, end: endError };
}

// An end before the start shows on the end field while the dates are picked.
function vacationRangePreviewError(startDate: string, endDate: string): string | null {
  return startDate && endDate && endDate < startDate ? REQUEST_ERROR_MESSAGES.invalid_range : null;
}

type VacationRequestForm = ReturnType<typeof useVacationRequestForm>;

/** The request's values, their checks, the counted days and the save. */
function useVacationRequestForm(onClose: (saved: boolean) => void) {
  const todayIso = getBusinessTodayIso();
  const [startDate, setStartDate] = useState<string>(todayIso);
  const [endDate, setEndDate] = useState<string>(todayIso);
  const [halfDay, setHalfDay] = useState(false);
  const [comment, setComment] = useState('');
  const { run: runSave, isPending: isSaving } = useServerAction(createVacationRequest);
  const [error, setError] = useState<string | null>(null);
  const [dateErrors, setDateErrors] = useState<VacationRequestDateErrors>({});

  const isSingleDay = startDate === endDate;
  const dayPortion = halfDay && isSingleDay ? 'half_day' : 'full';
  const rangePreviewError = vacationRangePreviewError(startDate, endDate);

  const preview = useVacationDaysPreview({ startDate, endDate, dayPortion });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setError(null);

    const { start: startError, end: endError } = vacationRequestDateErrors(startDate, endDate);
    setDateErrors({ start: startError, end: endError });
    if (focusFirstInvalidField({ 'vacation-start-date': startError, 'vacation-end-date': endError })) return;

    const saveFailedMessage = 'Der Antrag konnte nicht gespeichert werden.';
    try {
      const result = await runSave({
        startDate,
        endDate,
        dayPortion,
        ...(comment.trim() ? { comment: comment.trim() } : {}),
      });
      if (result.success) {
        onClose(true);
      } else {
        setError(getVacationRequestErrorMessage(result.error, saveFailedMessage));
      }
    } catch {
      setError(saveFailedMessage);
    }
  };

  return {
    startDate,
    setStartDate,
    endDate,
    setEndDate,
    halfDay,
    setHalfDay,
    isSingleDay,
    comment,
    setComment,
    dateErrors,
    rangePreviewError,
    preview,
    isSaving,
    error,
    handleSubmit,
  };
}

function VacationRequestPeriodFields({ form }: { form: VacationRequestForm }) {
  const { startDate, setStartDate, endDate, setEndDate, isSaving, dateErrors } = form;
  const { invalidatePreview } = form.preview;
  return (
    <>
      <FormPair>
        <AbsenceDateField
          id="vacation-start-date"
          label="Von"
          value={startDate}
          onChange={(next) => {
            const nextEnd = next && (!endDate || endDate < next) ? next : endDate;
            if (next === startDate && nextEnd === endDate) return;
            invalidatePreview();
            setStartDate(next);
            if (nextEnd !== endDate) setEndDate(nextEnd);
          }}
          error={dateErrors.start}
          disabled={isSaving}
        />
        <AbsenceDateField
          id="vacation-end-date"
          label="Bis"
          value={endDate}
          onChange={(next) => {
            if (next === endDate) return;
            invalidatePreview();
            setEndDate(next);
          }}
          error={dateErrors.end ?? form.rangePreviewError}
          disabled={isSaving}
        />
      </FormPair>
      <HalfDayCheckbox
        id="vacation-half-day"
        label="Halbtägig (0,5 Tage)"
        isSingleDay={form.isSingleDay}
        checked={form.halfDay}
        onChange={(checked) => {
          invalidatePreview();
          form.setHalfDay(checked);
        }}
        disabled={isSaving}
      />
    </>
  );
}

function VacationRequestFields({
  form,
  hasEntitlement,
}: {
  form: VacationRequestForm;
  hasEntitlement: boolean;
}) {
  return (
    <>
      <VacationRequestPeriodFields form={form} />
      <VacationDaysPreviewStatus preview={form.preview} rangePreviewError={form.rangePreviewError} />
      <Field density="form" label="Notiz (optional)" htmlFor="vacation-comment">
        <Textarea
          placeholder="z. B. Familienfeier"
          value={form.comment}
          onChange={(event) => form.setComment(event.target.value)}
          disabled={form.isSaving}
        />
      </Field>
      {!hasEntitlement && (
        <p className="text-xs text-muted-foreground">
          Hinweis: Für dich ist noch kein Urlaubsanspruch hinterlegt. Der Antrag ist trotzdem möglich; die
          Freigabe entscheidet dein Betrieb.
        </p>
      )}
    </>
  );
}

export function OwnVacationRequestDialog({
  hasEntitlement,
  open,
  onOpenChange,
}: OwnAbsenceDialogProps & { hasEntitlement: boolean }) {
  const form = useVacationRequestForm((wasSaved) => onOpenChange(false, wasSaved));
  return (
    <DialogLayout
      open={open}
      size="md"
      onOpenChange={onOpenChange}
      title="Urlaub beantragen"
      description="Der Antrag wird zur Freigabe eingereicht. Wochenenden, Feiertage, Betriebsruhe und freie Tage laut Arbeitszeitmodell kosten keine Urlaubstage."
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          onSubmit: (event) => void form.handleSubmit(event),
          submit: {
            label: 'Antrag einreichen',
            pending: form.isSaving,
            disabled: form.preview.isPreviewing,
            pendingLabel: 'Wird eingereicht…',
          },
          error: form.error,
          sections: [{ fields: <VacationRequestFields form={form} hasEntitlement={hasEntitlement} /> }],
        },
      }}
    />
  );
}
