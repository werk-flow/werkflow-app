'use client';

import { useLayoutEffect, useState } from 'react';

import { useBanner } from '@/components/ui/banner';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { recordSicknessForMember } from '@/lib/sickness/actions';
import { SICKNESS_ERROR_MESSAGES, type SicknessAbsenceType, type SicknessReport } from '@/lib/sickness/types';
import type { ClosedMonths } from '@/lib/time-accounts/closed-months-missing-absences';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { logError } from '@/lib/logging';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

export type SicknessReportRecordForm = ReturnType<typeof useSicknessReportRecordForm>;

/**
 * The saved report, whether it overlaps approved vacation (`null` when that could not be checked), and
 * the closed months that miss it.
 */
export type RecordedSickness = {
  report: SicknessReport;
  vacationOverlap: boolean | null;
  closedMonths: ClosedMonths;
};

type ReportInput = 'type' | 'start' | 'end' | 'half-day' | 'reason';
const PERIOD: readonly ReportInput[] = ['start', 'end'];

// Keep a refusal through unrelated edits. Its first field receives focus once enabled.
const REPORT_INPUTS: Readonly<Partial<Record<string, readonly ReportInput[]>>> = {
  invalid_type: ['type'],
  reason_required: ['reason'],
  start_too_far_past: ['start'],
  start_too_far_future: ['start'],
  invalid_dates: PERIOD,
  overlap_conflict: PERIOD,
  invalid_range: ['end', 'start'],
  range_too_long: ['end', 'start'],
  invalid_portion: ['half-day'],
  half_day_needs_single_day: ['start', 'end', 'half-day'],
};

export function useReportFailure(mode: 'record' | 'correct', endKnown: boolean, pending: boolean) {
  const [failure, setError] = useState<string | null>(null);
  const inputs = failure ? REPORT_INPUTS[failure] : undefined;
  const fallback =
    mode === 'record'
      ? 'Die Meldung konnte nicht gespeichert werden.'
      : 'Die Korrektur konnte nicht gespeichert werden.';
  const error = failure && describeFailure(failure, SICKNESS_ERROR_MESSAGES, fallback);
  const field = inputs?.[0];
  const control = field === 'end' && !endKnown ? 'start' : field;
  useLayoutEffect(() => {
    if (control && error && !pending) focusFirstInvalidField({ [`${mode}-sickness-${control}`]: error });
  }, [control, error, mode, pending]);

  function edit<T>(key: ReportInput, set: (value: T) => void) {
    return (value: T) => {
      if (inputs?.includes(key)) setError(null);
      set(value);
    };
  }
  return { error, setError, edit, fallback };
}

type SicknessRecordOutcome = {
  showBanner: ReturnType<typeof useBanner>['showBanner'];
  setRecorded: (recorded: RecordedSickness) => void;
  setError: (error: string | null) => void;
};

/**
 * Confirms a recorded report and keeps the dialog open on what it affects
 * (the visits to rearrange, an overlap with vacation, closed months) until the
 * office closes it, never raced by a timer; or shows why it was refused.
 */
function showRecordOutcome(
  result: Awaited<ReturnType<typeof recordSicknessForMember>>,
  { showBanner, setRecorded, setError }: SicknessRecordOutcome,
) {
  if (result.success) {
    showBanner({
      variant: 'success',
      message: 'Die Krankmeldung wurde erfasst.',
    });
    const { report, vacationOverlap, closedMonths } = result;
    setRecorded({ report, vacationOverlap, closedMonths });
  } else {
    setError(result.error);
  }
}

export function useSicknessReportRecordForm(recordId: string) {
  const todayIso = getBusinessTodayIso();
  const { showBanner } = useBanner();
  const [absenceType, setAbsenceType] = useState<SicknessAbsenceType>('krankheit');
  const [startDate, setStartDate] = useState<string>(todayIso);
  const [endKnown, setEndKnown] = useState(false);
  const [endDate, setEndDate] = useState<string>(todayIso);
  const [halfDay, setHalfDay] = useState(false);
  const [evidenceRequired, setEvidenceRequired] = useState(false);
  const { run: runSave, isPending: isSaving } = useServerAction(recordSicknessForMember);
  const { error, setError, edit, fallback } = useReportFailure('record', endKnown, isSaving);
  const [recorded, setRecorded] = useState<RecordedSickness | null>(null);
  const [attempted, setAttempted] = useState(false);
  const isSingleDay = endKnown && startDate === endDate;

  const fieldErrors = {
    start: startDate ? undefined : 'Bitte wähle ein Datum aus.',
    end:
      endKnown && !endDate
        ? 'Bitte wähle ein Datum aus.'
        : endKnown && endDate < startDate
          ? SICKNESS_ERROR_MESSAGES.invalid_range
          : undefined,
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setError(null);
    setAttempted(true);
    const invalid = focusFirstInvalidField({
      'record-sickness-start': fieldErrors.start,
      'record-sickness-end': fieldErrors.end,
    });
    if (invalid) return;

    try {
      const result = await runSave({
        employeeRecordId: recordId,
        absenceType,
        startDate,
        endDate: endKnown ? endDate : null,
        dayPortion: halfDay && isSingleDay ? 'half_day' : 'full',
        evidenceRequired,
      });
      showRecordOutcome(result, { showBanner, setRecorded, setError });
    } catch (submitError) {
      logError('Error recording sickness:', submitError);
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
    evidenceRequired,
    setEvidenceRequired,
    isSaving,
    error,
    recorded,
    fieldErrors: attempted ? fieldErrors : undefined,
    isSingleDay,
    handleSubmit,
  };
}
