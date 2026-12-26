'use client';

import { useState } from 'react';

import { useBanner } from '@/components/ui/banner';
import { useClosedMonthsNote } from '@/components/zeiterfassung/use-closed-months-note';
import { useServerAction } from '@/hooks/use-server-action';
import { useReportFailure } from './use-sickness-report-record-form';
import { correctSicknessReport } from '@/lib/sickness/actions';
import type { SicknessAbsenceType, SicknessReport } from '@/lib/sickness/types';
import { logError } from '@/lib/logging';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

export type SicknessReportCorrectionForm = ReturnType<typeof useSicknessReportCorrectionForm>;

type SicknessCorrectionOutcome = {
  showBanner: ReturnType<typeof useBanner>['showBanner'];
  setError: (error: string | null) => void;
  finishSave: ReturnType<typeof useClosedMonthsNote>['finishSave'];
};

/** Confirms a saved correction, or shows why it was refused. */
function showCorrectionOutcome(
  result: Awaited<ReturnType<typeof correctSicknessReport>>,
  { showBanner, setError, finishSave }: SicknessCorrectionOutcome,
) {
  if (result.success) {
    showBanner({
      variant: 'success',
      message: 'Die Krankmeldung wurde korrigiert.',
    });
    finishSave(result.closedMonths);
  } else {
    setError(result.error);
  }
}

export function useSicknessReportCorrectionForm(report: SicknessReport, onClose: (saved: boolean) => void) {
  const { showBanner } = useBanner();
  const [absenceType, setAbsenceType] = useState<SicknessAbsenceType>(report.absenceType);
  const [startDate, setStartDate] = useState<string>(report.startDate);
  const [endKnown, setEndKnown] = useState(report.endDate !== null);
  const [endDate, setEndDate] = useState<string>(report.endDate ?? report.startDate);
  const [halfDay, setHalfDay] = useState(report.dayPortion === 'half_day');
  const [reason, setReason] = useState('');
  const { run: runSave, isPending: isSaving } = useServerAction(correctSicknessReport);
  const { error, setError, edit, fallback } = useReportFailure('correct', endKnown, isSaving);
  const [attempted, setAttempted] = useState(false);
  const saved = useClosedMonthsNote('office', onClose);
  const isSingleDay = endKnown && startDate === endDate;

  const fieldErrors = {
    start: startDate ? undefined : 'Bitte wähle ein Datum aus.',
    end: endKnown && !endDate ? 'Bitte wähle ein Datum aus.' : undefined,
    reason: reason.trim() ? undefined : 'Bitte gib einen Grund für die Korrektur an.',
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setError(null);
    setAttempted(true);
    const invalid = focusFirstInvalidField({
      'correct-sickness-start': fieldErrors.start,
      'correct-sickness-end': fieldErrors.end,
      'correct-sickness-reason': fieldErrors.reason,
    });
    if (invalid) return;

    try {
      const result = await runSave({
        reportId: report.id,
        absenceType,
        startDate,
        endDate: endKnown ? endDate : null,
        dayPortion: halfDay && isSingleDay ? 'half_day' : 'full',
        reason: reason.trim(),
      });
      showCorrectionOutcome(result, { showBanner, setError, finishSave: saved.finishSave });
    } catch (submitError) {
      logError('Error correcting sickness report:', submitError);
      setError(fallback);
    }
  };

  return {
    absenceType,
    setAbsenceType: edit<SicknessAbsenceType>('type', setAbsenceType),
    startDate,
    setStartDate: edit<string>('start', setStartDate),
    endKnown,
    setEndKnown: edit<boolean>('end', setEndKnown),
    endDate,
    setEndDate: edit<string>('end', setEndDate),
    halfDay,
    setHalfDay: edit<boolean>('half-day', setHalfDay),
    reason,
    setReason: edit<string>('reason', setReason),
    isSaving,
    error,
    saved,
    fieldErrors: attempted ? fieldErrors : undefined,
    isSingleDay,
    handleSubmit,
  };
}
