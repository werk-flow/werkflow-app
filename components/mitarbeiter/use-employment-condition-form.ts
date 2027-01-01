'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

import { useBanner } from '@/components/ui/banner';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import {
  addEmploymentCondition,
  updateEmploymentCondition,
  type EmploymentConditionInput,
} from '@/lib/personnel/actions';
import type { EmploymentCondition, EmploymentType } from '@/lib/personnel/types';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { formatDecimalDe, parseBoundedDecimalInput } from '@/lib/ui/decimal';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { CONDITION_ERROR_MESSAGES } from './employment-condition-format';

export type EmploymentConditionFormInput = {
  recordId: string;
  condition: EmploymentCondition | null;
  /** Receives a corrected version with its saved values, before the dialog closes. */
  onCorrected: (saved: EmploymentCondition) => void;
  onClose: (saved: boolean) => void;
};

/** The German text of a stored decimal, empty when none is stored. */
function optionalDecimalText(value: number | null | undefined, maxFractionDigits: number): string {
  return value !== null && value !== undefined ? formatDecimalDe(value, maxFractionDigits) : '';
}

/** The field errors of one submit; a parsed decimal of `undefined` failed its parse. */
function employmentConditionFieldErrors(
  validFrom: string,
  parsedWeeklyHours: number | null | undefined,
  parsedVacationDays: number | null | undefined,
) {
  return {
    validFrom: validFrom ? undefined : CONDITION_ERROR_MESSAGES.invalid_valid_from,
    weeklyHours:
      parsedWeeklyHours === undefined
        ? 'Bitte gib die Wochenstunden als Zahl mit höchstens zwei Nachkommastellen an.'
        : undefined,
    vacationDays:
      parsedVacationDays === undefined
        ? 'Bitte gib die Urlaubstage als Zahl mit höchstens einer Nachkommastelle an.'
        : undefined,
  };
}

/** Adds a condition, or corrects the one the form opened with. */
function saveCondition(
  recordId: string,
  condition: EmploymentCondition | null,
  input: EmploymentConditionInput,
) {
  const save = condition
    ? updateEmploymentCondition(condition.id, condition, input)
    : addEmploymentCondition(recordId, input);
  // A rejected Server Action shows the fallback instead of a stuck spinner.
  return save.catch(() => ({ success: false as const, error: undefined }));
}

/** Field state, validation and save of the employment condition dialog. */
export function useEmploymentConditionForm({
  recordId,
  condition,
  onCorrected,
  onClose,
}: EmploymentConditionFormInput) {
  const [validFrom, setValidFrom] = useState<string>(condition?.validFrom ?? getBusinessTodayIso());
  const [employmentType, setEmploymentType] = useState<EmploymentType>(
    condition?.employmentType ?? 'vollzeit',
  );
  const [weeklyHours, setWeeklyHours] = useState<string>(optionalDecimalText(condition?.weeklyHours, 2));
  const [vacationDays, setVacationDays] = useState<string>(
    optionalDecimalText(condition?.vacationDaysPerYear, 1),
  );
  const [note, setNote] = useState<string>(condition?.note ?? '');
  const { run: save, isPending: isSaving } = useServerAction(saveCondition);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    validFrom?: string | undefined;
    weeklyHours?: string | undefined;
    vacationDays?: string | undefined;
  }>({});
  const { showBanner } = useBanner();
  const router = useRouter();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setError(null);

    // The columns hold two (hours) and one (days) fractional digits.
    const parsedWeeklyHours = parseBoundedDecimalInput(weeklyHours, 2);
    const parsedVacationDays = parseBoundedDecimalInput(vacationDays, 1);
    const nextFieldErrors = employmentConditionFieldErrors(validFrom, parsedWeeklyHours, parsedVacationDays);
    setFieldErrors(nextFieldErrors);
    const invalid = focusFirstInvalidField({
      'condition-valid-from': nextFieldErrors.validFrom,
      'condition-weekly-hours': nextFieldErrors.weeklyHours,
      'condition-vacation-days': nextFieldErrors.vacationDays,
    });
    if (invalid) return;

    const input = {
      validFrom,
      employmentType,
      weeklyHours: parsedWeeklyHours ?? null,
      vacationDaysPerYear: parsedVacationDays ?? null,
      note: note.trim().length > 0 ? note.trim() : null,
    };
    const result = await save(recordId, condition, input);

    if (result.success) {
      showBanner({ variant: 'success', message: 'Die Kondition wurde gespeichert.' });
      if (condition) onCorrected({ ...condition, ...input });
      onClose(true);
    } else {
      // The list behind the dialog then holds the values the next opening starts from.
      if (result.error === 'stale_version') router.refresh();
      setError(
        describeFailure(
          result.error ?? '',
          CONDITION_ERROR_MESSAGES,
          'Die Kondition konnte nicht gespeichert werden.',
        ),
      );
    }
  };

  return {
    validFrom,
    setValidFrom,
    employmentType,
    setEmploymentType,
    weeklyHours,
    setWeeklyHours,
    vacationDays,
    setVacationDays,
    note,
    setNote,
    isSaving,
    error,
    fieldErrors,
    handleSubmit,
  };
}
