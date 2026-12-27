'use client';

import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { useClosedMonthsNote } from '@/components/zeiterfassung/use-closed-months-note';
import { useServerAction } from '@/hooks/use-server-action';
import { endSicknessReport } from '@/lib/sickness/actions';
import { SICKNESS_ERROR_MESSAGES, type SicknessReport } from '@/lib/sickness/types';
import { describeFailure } from '@werkflow/copy/action-messages';
import { toLocalDateString, formatGermanDate } from '@/lib/utils';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { OwnSicknessSaved } from './sickness-section-saved';

export function OwnSicknessEndDialog({
  report,
  onClose,
}: {
  report: SicknessReport;
  onClose: (saved: boolean) => void;
}) {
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

  return (
    <Dialog open onOpenChange={(open) => !open && saved.close()} pending={isSaving}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Enddatum setzen</DialogTitle>
          <DialogDescription>
            {saved.note
              ? 'Das Enddatum ist gespeichert.'
              : `Krankmeldung ab ${formatGermanDate(report.startDate)}. Mit dem Enddatum endet die Abwesenheit.`}
          </DialogDescription>
        </DialogHeader>
        {saved.note ? (
          <OwnSicknessSaved notes={[saved.note]} onAcknowledge={saved.close} />
        ) : (
          <OwnSicknessEndForm
            endDate={endDate}
            setEndDate={setEndDate}
            endDateError={attempted ? endDateError : undefined}
            error={error}
            isSaving={isSaving}
            onSubmit={handleSubmit}
            onCancel={() => onClose(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function OwnSicknessEndForm({
  endDate,
  setEndDate,
  endDateError,
  error,
  isSaving,
  onSubmit,
  onCancel,
}: {
  endDate: string;
  setEndDate: (endDate: string) => void;
  endDateError: string | undefined;
  error: string | null;
  isSaving: boolean;
  onSubmit: (event: React.FormEvent) => void;
  onCancel: () => void;
}) {
  return (
    <form onSubmit={onSubmit} noValidate>
      <div className="grid gap-4 py-4">
        <Field label="Letzter Tag" htmlFor="sickness-end-date-edit" required error={endDateError}>
          <DatePicker
            ariaLabel="Letzter Tag"
            value={endDate ? new Date(`${endDate}T00:00:00`) : undefined}
            onChange={(date) => setEndDate(date ? toLocalDateString(date) : '')}
            disabled={isSaving}
          />
        </Field>
        <ErrorText>{error}</ErrorText>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={isSaving}>
          Abbrechen
        </Button>
        <Button pending={isSaving} type="submit" disabled={isSaving}>
          {isSaving ? 'Wird gespeichert…' : 'Enddatum speichern'}
        </Button>
      </DialogFooter>
    </form>
  );
}
