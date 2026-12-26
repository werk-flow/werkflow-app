'use client';

import { useState, useLayoutEffect } from 'react';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { SavedAbsenceNote } from '@/components/zeiterfassung/saved-absence-note';
import { useClosedMonthsNote } from '@/components/zeiterfassung/use-closed-months-note';
import { useServerAction } from '@/hooks/use-server-action';
import { Checkbox } from '@/components/ui/checkbox';
import { DatePicker } from '@/components/ui/date-picker';
import { useBanner } from '@/components/ui/banner';
import { describeFailure } from '@werkflow/copy/action-messages';
import { Field } from '@/components/ui/field';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cancelSicknessReport, endSicknessReport, setSicknessEvidence } from '@/lib/sickness/actions';
import { formatSicknessRange, SICKNESS_ERROR_MESSAGES, type SicknessReport } from '@/lib/sickness/types';
import { toLocalDateString } from '@/lib/utils';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { logError } from '@/lib/logging';

import { savedSicknessContent } from './sickness-report-saved';

const END_DATE_FAILURES = [
  'invalid_dates',
  'invalid_range',
  'range_too_long',
  'half_day_needs_single_day',
  'overlap_conflict',
];
const END_DATE_FAILED = 'Das Enddatum konnte nicht gespeichert werden.';

/** The end date, its checks and its save; `saved` holds what the office reads after it. */
function useManagerEndForm(report: SicknessReport, onClose: (saved: boolean) => void) {
  const todayIso = getBusinessTodayIso();
  const { showBanner } = useBanner();
  const [endDate, setEndDate] = useState<string>(
    report.endDate ?? (todayIso >= report.startDate ? todayIso : report.startDate),
  );
  const { run: runSave, isPending: isSaving } = useServerAction(endSicknessReport);
  const [error, setError] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);
  const endDateError = endDate ? undefined : 'Bitte wähle ein Enddatum aus.';
  const [refusal, setRefusal] = useState<string>();
  const saved = useClosedMonthsNote('office', onClose);
  useLayoutEffect(() => {
    if (refusal) focusFirstInvalidField({ 'manager-sickness-end': refusal });
  }, [refusal]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setError(null);
    setRefusal(undefined);
    setAttempted(true);
    if (focusFirstInvalidField({ 'manager-sickness-end': endDateError })) return;

    try {
      const result = await runSave({ reportId: report.id, endDate });
      if (result.success) {
        showBanner({ variant: 'success', message: 'Das Enddatum wurde gespeichert.' });
        saved.finishSave(result.closedMonths);
      } else {
        const message = describeFailure(result.error, SICKNESS_ERROR_MESSAGES, END_DATE_FAILED);
        if (END_DATE_FAILURES.includes(result.error)) setRefusal(message);
        else setError(message);
      }
    } catch (submitError) {
      logError('Error ending sickness report:', submitError);
      setError(END_DATE_FAILED);
    }
  };

  const changeEndDate = (date: Date | undefined) => {
    setRefusal(undefined);
    setEndDate(date ? toLocalDateString(date) : '');
  };
  const fieldError = attempted ? (endDateError ?? refusal) : undefined;
  return { endDate, changeEndDate, fieldError, isSaving, error, saved, handleSubmit };
}

export function ManagerEndDialog({
  report,
  onClose,
}: {
  report: SicknessReport;
  onClose: (saved: boolean) => void;
}) {
  const { endDate, changeEndDate, fieldError, isSaving, error, saved, handleSubmit } = useManagerEndForm(
    report,
    onClose,
  );
  return (
    <DialogLayout
      open
      size="md"
      onOpenChange={(open) => !open && saved.close()}
      title="Enddatum setzen"
      description={
        saved.note ? 'Das Enddatum ist gespeichert.' : `Krankmeldung vom ${formatSicknessRange(report)}.`
      }
      state={
        saved.note
          ? {
              kind: 'ready',
              ...savedSicknessContent(<SavedAbsenceNote>{saved.note}</SavedAbsenceNote>, saved.close),
            }
          : {
              kind: 'form',
              form: {
                kind: 'ready',
                sections: [
                  {
                    fields: (
                      <EndDateField
                        error={fieldError}
                        value={endDate}
                        disabled={isSaving}
                        onChange={changeEndDate}
                      />
                    ),
                  },
                ],
                onSubmit: handleSubmit,
                submit: { label: 'Enddatum speichern', pending: isSaving, pendingLabel: 'Wird gespeichert…' },
                error,
              },
            }
      }
    />
  );
}

function EndDateField({
  error,
  value,
  disabled,
  onChange,
}: {
  error: string | undefined;
  value: string;
  disabled: boolean;
  onChange: (date: Date | undefined) => void;
}) {
  return (
    <Field density="form" label="Letzter Tag" htmlFor="manager-sickness-end" required error={error}>
      <DatePicker
        ariaLabel="Letzter Tag"
        value={value ? new Date(`${value}T00:00:00`) : undefined}
        onChange={onChange}
        disabled={disabled}
      />
    </Field>
  );
}

export function EvidenceDialog({
  report,
  onClose,
}: {
  report: SicknessReport;
  onClose: (saved: boolean) => void;
}) {
  const { showBanner } = useBanner();
  const [evidenceRequired, setEvidenceRequired] = useState(report.evidenceRequired);
  const [received, setReceived] = useState(report.evidenceStatus === 'received');
  const { run: runSave, isPending: isSaving } = useServerAction(setSicknessEvidence);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setError(null);
    try {
      const result = await runSave({
        reportId: report.id,
        evidenceRequired,
        evidenceStatus: evidenceRequired ? (received ? 'received' : 'pending') : 'not_required',
      });
      if (result.success) {
        showBanner({
          variant: 'success',
          message: 'Der Nachweis-Status wurde gespeichert.',
        });
        onClose(true);
      } else {
        setError(
          describeFailure(
            result.error,
            SICKNESS_ERROR_MESSAGES,
            'Der Nachweis-Status konnte nicht gespeichert werden.',
          ),
        );
      }
    } catch (submitError) {
      logError('Error updating sickness evidence:', submitError);
      setError('Der Nachweis-Status konnte nicht gespeichert werden.');
    }
  };

  return (
    <DialogLayout
      open
      size="md"
      onOpenChange={(open) => !open && onClose(false)}
      title="Nachweis verwalten"
      description="Ob ein Nachweis verlangt wird, entscheidet der Betrieb. WerkFlow vermerkt nur den Status – Dateien werden hier nicht gespeichert."
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          sections: [
            {
              fields: (
                <EvidenceDialogFields
                  evidenceRequired={evidenceRequired}
                  setEvidenceRequired={setEvidenceRequired}
                  received={received}
                  setReceived={setReceived}
                  isSaving={isSaving}
                />
              ),
            },
          ],
          onSubmit: handleSubmit,
          submit: { label: 'Speichern', pending: isSaving, pendingLabel: 'Wird gespeichert…' },
          error,
        },
      }}
    />
  );
}

const CANCEL_FAILED = 'Die Meldung konnte nicht storniert werden.';

/** The reason and the save of a cancellation; `saved` holds what the office reads after it. */
function useManagerCancelForm(report: SicknessReport, onClose: (saved: boolean) => void) {
  const { showBanner } = useBanner();
  const [reason, setReason] = useState('');
  const { run: runSave, isPending: isSaving } = useServerAction(cancelSicknessReport);
  const [error, setError] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);
  const reasonError = reason.trim() ? undefined : 'Bitte gib einen Grund für die Stornierung an.';
  const saved = useClosedMonthsNote('office', onClose);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setError(null);
    setAttempted(true);
    if (focusFirstInvalidField({ 'cancel-sickness-reason': reasonError })) return;
    try {
      const result = await runSave({
        reportId: report.id,
        reason: reason.trim(),
      });
      if (result.success) {
        showBanner({
          variant: 'success',
          message: 'Die Krankmeldung wurde storniert.',
        });
        saved.finishSave(result.closedMonths);
      } else {
        setError(describeFailure(result.error, SICKNESS_ERROR_MESSAGES, CANCEL_FAILED));
      }
    } catch (submitError) {
      logError('Error cancelling sickness report:', submitError);
      setError(CANCEL_FAILED);
    }
  };

  const fieldError = attempted ? reasonError : undefined;
  return { reason, setReason, fieldError, isSaving, error, saved, handleSubmit };
}

export function ManagerCancelDialog({
  report,
  onClose,
}: {
  report: SicknessReport;
  onClose: (saved: boolean) => void;
}) {
  const form = useManagerCancelForm(report, onClose);
  const { reason, setReason, fieldError, isSaving, error, saved, handleSubmit } = form;
  return (
    <DialogLayout
      open
      size="md"
      onOpenChange={(open) => !open && saved.close()}
      title="Krankmeldung stornieren"
      description={
        saved.note
          ? 'Die Krankmeldung ist storniert.'
          : `Die Krankmeldung vom ${formatSicknessRange(report)} wird storniert und zählt nicht mehr als Abwesenheit.`
      }
      showDescriptionOnPhone
      state={
        saved.note
          ? {
              kind: 'ready',
              ...savedSicknessContent(<SavedAbsenceNote>{saved.note}</SavedAbsenceNote>, saved.close),
            }
          : {
              kind: 'form',
              form: {
                kind: 'ready',
                onSubmit: handleSubmit,
                submit: {
                  label: 'Stornieren',
                  variant: 'destructive',
                  pending: isSaving,
                  pendingLabel: 'Wird storniert…',
                },
                error,
                sections: [
                  {
                    fields: (
                      <ManagerCancelReasonField
                        reason={reason}
                        setReason={setReason}
                        error={fieldError}
                        isSaving={isSaving}
                      />
                    ),
                  },
                ],
              },
            }
      }
    />
  );
}

type EvidenceDialogFieldsProps = {
  evidenceRequired: boolean;
  setEvidenceRequired: (required: boolean) => void;
  received: boolean;
  setReceived: (received: boolean) => void;
  isSaving: boolean;
};

function EvidenceDialogFields({
  evidenceRequired,
  setEvidenceRequired,
  received,
  setReceived,
  isSaving,
}: EvidenceDialogFieldsProps) {
  return (
    <>
      <div className="flex items-center gap-2">
        <Checkbox
          id="evidence-required"
          checked={evidenceRequired}
          onCheckedChange={(checked) => setEvidenceRequired(checked === true)}
          disabled={isSaving}
        />
        <Label htmlFor="evidence-required" className="text-sm font-normal">
          Nachweis erforderlich
        </Label>
      </div>

      {evidenceRequired && (
        <div className="flex items-center gap-2">
          <Checkbox
            id="evidence-received"
            checked={received}
            onCheckedChange={(checked) => setReceived(checked === true)}
            disabled={isSaving}
          />
          <Label htmlFor="evidence-received" className="text-sm font-normal">
            Nachweis erhalten
          </Label>
        </div>
      )}
    </>
  );
}

type ManagerCancelReasonFieldProps = {
  reason: string;
  setReason: (reason: string) => void;
  error: string | undefined;
  isSaving: boolean;
};

function ManagerCancelReasonField({ reason, setReason, error, isSaving }: ManagerCancelReasonFieldProps) {
  return (
    <Field density="form" label="Grund" htmlFor="cancel-sickness-reason" required error={error}>
      <Textarea
        placeholder="z. B. versehentlich erfasst"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        disabled={isSaving}
      />
    </Field>
  );
}
