'use client';

import { useState } from 'react';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { useClosedMonthsNote } from '@/components/zeiterfassung/use-closed-months-note';
import { useServerAction } from '@/hooks/use-server-action';
import { endSicknessReport } from '@/lib/sickness/actions';
import { SICKNESS_ERROR_MESSAGES, type SicknessReport } from '@/lib/sickness/types';
import { describeFailure } from '@werkflow/copy/action-messages';
import { formatGermanDate } from '@/lib/utils';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { AbsenceDateField } from './absence-form-fields';
import type { OwnAbsenceDialogProps } from './own-absence-dialogs';
import { ownSicknessSaved } from './sickness-section-saved';

/** The last day, its check and its save; `saved` holds what the person reads after it. */
function useOwnSicknessEndForm(report: SicknessReport, onClose: (saved: boolean) => void) {
  const todayIso = getBusinessTodayIso();
  const [endDate, setEndDate] = useState<string>(
    report.endDate ?? (todayIso >= report.startDate ? todayIso : report.startDate),
  );
  const { run: runSave, isPending: isSaving } = useServerAction(endSicknessReport);
  const [error, setError] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);
  const saved = useClosedMonthsNote('own', onClose);
  const endDateError = endDate ? undefined : 'Bitte wähle ein Enddatum aus.';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setError(null);
    setAttempted(true);
    if (focusFirstInvalidField({ 'sickness-end-date-edit': endDateError })) return;

    try {
      const result = await runSave({
        reportId: report.id,
        endDate,
      });
      if (result.success) {
        saved.finishSave(result.closedMonths);
      } else {
        setError(
          describeFailure(
            result.error,
            SICKNESS_ERROR_MESSAGES,
            'Das Enddatum konnte nicht gespeichert werden.',
          ),
        );
      }
    } catch {
      setError('Das Enddatum konnte nicht gespeichert werden.');
    }
  };

  const fieldError = attempted ? endDateError : undefined;
  return { endDate, setEndDate, fieldError, isSaving, error, saved, handleSubmit };
}

export function OwnSicknessEndDialog({
  report,
  open,
  onOpenChange,
}: OwnAbsenceDialogProps & { report: SicknessReport }) {
  const { endDate, setEndDate, fieldError, isSaving, error, saved, handleSubmit } = useOwnSicknessEndForm(
    report,
    (wasSaved) => onOpenChange(false, wasSaved),
  );
  return (
    <DialogLayout
      open={open}
      size="md"
      onOpenChange={(next) => !next && saved.close()}
      title="Enddatum setzen"
      description={
        saved.note
          ? 'Das Enddatum ist gespeichert.'
          : `Krankmeldung ab ${formatGermanDate(report.startDate)}. Mit dem Enddatum endet die Abwesenheit.`
      }
      state={
        saved.note
          ? { kind: 'ready', ...ownSicknessSaved([saved.note], saved.close) }
          : {
              kind: 'form',
              form: {
                kind: 'ready',
                onSubmit: (event) => void handleSubmit(event),
                submit: { label: 'Enddatum speichern', pending: isSaving, pendingLabel: 'Wird gespeichert…' },
                error,
                sections: [
                  {
                    fields: (
                      <AbsenceDateField
                        id="sickness-end-date-edit"
                        label="Letzter Tag"
                        value={endDate}
                        onChange={setEndDate}
                        error={fieldError}
                        disabled={isSaving}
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
