'use client';

import { useLayoutEffect, useState } from 'react';

import { useBanner } from '@/components/ui/banner';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { logError } from '@/lib/logging';
import { addSchoolDay } from '@/lib/personnel/school-day-actions';
import { SCHOOL_DAY_ERROR_MESSAGES } from '@/lib/personnel/school-days';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

export const SCHOOL_DAY_KIND_LABELS = {
  weekday: 'Fester Schultag pro Woche',
  block: 'Blockunterricht',
} as const;
export type SchoolDayFormKind = keyof typeof SCHOOL_DAY_KIND_LABELS;

export type AddSchoolDayForm = ReturnType<typeof useAddSchoolDayForm>;

const SAVE_FAILED = 'Die Berufsschule konnte nicht gespeichert werden.';

type SchoolInput = 'start' | 'end' | 'weekday' | 'kind';
const PERIOD: readonly SchoolInput[] = ['start', 'end'];
// The first field takes focus. Changing any input that caused a refusal retires it.
const SCHOOL_INPUTS: Readonly<Partial<Record<string, readonly SchoolInput[]>>> = {
  start_too_early: ['start'],
  weekday_required: ['weekday', 'kind'],
  block_needs_end: ['end', 'kind'],
  range_too_long: ['end', 'start', 'kind'],
  invalid_range: PERIOD,
  invalid_dates: PERIOD,
  school_day_overlap: ['start', 'end', 'weekday', 'kind'],
  not_an_apprentice: PERIOD,
  period_closed: PERIOD,
};

/** The add dialog's state: a weekly rule or a block, its dates, and the save with its first-frame pending state. */
export function useAddSchoolDayForm(recordId: string, onClose: (saved: boolean) => void) {
  const { showBanner } = useBanner();
  const [kind, setKind] = useState<SchoolDayFormKind>('weekday');
  const [weekday, setWeekday] = useState<number>(0);
  const [startDate, setStartDate] = useState(getBusinessTodayIso());
  const [endKnown, setEndKnown] = useState(false);
  const [endDate, setEndDate] = useState('');
  const [attempted, setAttempted] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const error = failure && describeFailure(failure, SCHOOL_DAY_ERROR_MESSAGES, SAVE_FAILED);
  const { run, isPending } = useServerAction(addSchoolDay);
  const needsEnd = kind === 'block' || endKnown;

  const endError = (): string | undefined => {
    if (!needsEnd) return undefined;
    if (!endDate) return 'Bitte wähle ein Datum aus.';
    return endDate < startDate ? SCHOOL_DAY_ERROR_MESSAGES.invalid_range : undefined;
  };

  const fieldErrors = { start: startDate ? undefined : 'Bitte wähle ein Datum aus.', end: endError() };
  const inputs = failure ? SCHOOL_INPUTS[failure] : undefined;
  useLayoutEffect(() => {
    const field = inputs?.[0];
    if (field && error && !isPending) focusFirstInvalidField({ [`school-day-${field}`]: error });
  }, [inputs, error, isPending]);

  function edit<T>(field: SchoolInput, set: (value: T) => void) {
    return (value: T) => {
      // Switching kind can hide or restore a block's last day without editing the date itself.
      const changesEnd = field === 'kind' && value !== kind && !endKnown && endDate !== '';
      if (inputs?.includes(field) || (changesEnd && inputs?.includes('end'))) setFailure(null);
      set(value);
    };
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isPending) return;
    setFailure(null);
    setAttempted(true);
    if (focusFirstInvalidField({ 'school-day-start': fieldErrors.start, 'school-day-end': fieldErrors.end }))
      return;
    try {
      const result = await run({
        employeeRecordId: recordId,
        kind,
        weekday: kind === 'weekday' ? weekday : null,
        startDate,
        endDate: needsEnd ? endDate : null,
      });
      if (!result.success) {
        setFailure(result.error);
        return;
      }
      showBanner({ variant: 'success', message: 'Die Berufsschule wurde eingetragen.' });
      onClose(true);
    } catch (submitError) {
      logError('useAddSchoolDayForm: save failed', submitError);
      setFailure(SAVE_FAILED);
    }
  };

  return {
    kind,
    setKind: edit<SchoolDayFormKind>('kind', setKind),
    weekday,
    setWeekday: edit<number>('weekday', setWeekday),
    startDate,
    setStartDate: edit<string>('start', setStartDate),
    endKnown,
    setEndKnown: edit<boolean>('end', setEndKnown),
    endDate,
    setEndDate: edit<string>('end', setEndDate),
    needsEnd,
    error,
    fieldErrors: attempted ? fieldErrors : undefined,
    isPending,
    handleSubmit,
  };
}
