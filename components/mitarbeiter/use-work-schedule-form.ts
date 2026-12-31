'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

import { useBanner } from '@/components/ui/banner';
import { addWorkSchedule, updateWorkSchedule } from '@/lib/personnel/actions';
import type { WorkSchedule } from '@/lib/personnel/schedule';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { SCHEDULE_ERROR_MESSAGES, getScheduleErrorMessage } from './work-schedule-format';

// Default for a new schedule: the common full-time week; the office adjusts.
const DEFAULT_DAY_HOURS = ['8', '8', '8', '8', '8', '0', '0'];

export type WorkScheduleFormInput = {
  recordId: string;
  schedule: WorkSchedule | null;
  /** Receives a corrected version with its saved values, before the dialog closes. */
  onCorrected: (saved: WorkSchedule) => void;
  onClose: (saved: boolean) => void;
};

/** Field state, validation and save of the weekly schedule dialog. */
export function useWorkScheduleForm({ recordId, schedule, onCorrected, onClose }: WorkScheduleFormInput) {
  const [validFrom, setValidFrom] = useState<string>(schedule?.validFrom ?? getBusinessTodayIso());
  const [dayHours, setDayHours] = useState<string[]>(
    schedule
      ? schedule.dayMinutes.map((minutes) =>
          (minutes / 60).toLocaleString('de-DE', { maximumFractionDigits: 2 }),
        )
      : DEFAULT_DAY_HOURS,
  );
  const [note, setNote] = useState<string>(schedule?.note ?? '');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);
  const { showBanner } = useBanner();
  const router = useRouter();

  const parsedDayMinutes: (number | null)[] = dayHours.map((value) => {
    const trimmed = value.trim().replace(',', '.');
    if (trimmed.length === 0) return 0;
    const parsed = Number(trimmed);
    if (Number.isNaN(parsed) || parsed < 0 || parsed > 24) return null;
    return Math.round(parsed * 60);
  });

  const completeDayMinutes = parsedDayMinutes.every((m) => m !== null) ? parsedDayMinutes : null;
  const weeklyMinutes = completeDayMinutes ? completeDayMinutes.reduce((total, m) => total + m, 0) : null;
  const validFromError = validFrom ? undefined : SCHEDULE_ERROR_MESSAGES.invalid_valid_from;
  const dayErrors = parsedDayMinutes.map((m) =>
    m === null ? SCHEDULE_ERROR_MESSAGES.invalid_day_minutes : undefined,
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setError(null);
    setAttempted(true);
    const invalid = focusFirstInvalidField({
      'schedule-valid-from': validFromError,
      ...Object.fromEntries(dayErrors.map((dayError, index) => [`schedule-day-${index}`, dayError])),
    });
    // Every day parsed whenever no day error stopped the submit above.
    if (invalid || !completeDayMinutes) return;

    setIsSaving(true);
    const input = {
      validFrom,
      dayMinutes: completeDayMinutes,
      note: note.trim().length > 0 ? note.trim() : null,
    };
    // A rejected Server Action shows the fallback instead of a stuck spinner.
    const result = await (
      schedule ? updateWorkSchedule(schedule.id, schedule, input) : addWorkSchedule(recordId, input)
    )
      .catch(() => ({ success: false as const, error: undefined }))
      .finally(() => setIsSaving(false));

    if (result.success) {
      showBanner({
        variant: 'success',
        message: 'Der Wochenplan wurde gespeichert.',
      });
      if (schedule) onCorrected({ ...schedule, ...input });
      onClose(true);
    } else {
      // The list behind the dialog then holds the values the next opening starts from.
      if (result.error === 'stale_version') router.refresh();
      setError(
        getScheduleErrorMessage(result.error ?? '', 'Der Wochenplan konnte nicht gespeichert werden.'),
      );
    }
  };

  return {
    validFrom,
    setValidFrom,
    dayHours,
    setDayHours,
    note,
    setNote,
    isSaving,
    error,
    validFromError: attempted ? validFromError : undefined,
    dayErrors: attempted ? dayErrors : [],
    weeklyMinutes,
    handleSubmit,
  };
}
