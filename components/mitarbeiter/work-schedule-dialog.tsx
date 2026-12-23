'use client';

import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/field';
import { DatePicker } from '@/components/ui/date-picker';
import { FormPair } from '@/components/shared/form-layout';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { WEEKDAY_LABELS } from '@/lib/personnel/schedule';
import { formatDuration } from '@/lib/time-tracking/helpers';
import { toLocalDateString } from '@/lib/utils';
import { useWorkScheduleForm, type WorkScheduleFormInput } from './use-work-schedule-form';

type WorkScheduleDayHoursFieldsProps = Pick<
  ReturnType<typeof useWorkScheduleForm>,
  'dayHours' | 'setDayHours' | 'dayErrors' | 'weeklyMinutes' | 'isSaving'
>;

function WorkScheduleDayHoursFields({
  dayHours,
  setDayHours,
  dayErrors,
  weeklyMinutes,
  isSaving,
}: WorkScheduleDayHoursFieldsProps) {
  const days = WEEKDAY_LABELS.map((label, index) => (
    <Field
      key={label}
      density="form"
      label={label}
      htmlFor={`schedule-day-${index}`}
      error={dayErrors[index]}
    >
      <Input
        inputMode="decimal"
        value={dayHours[index]}
        onChange={(e) => {
          const next = [...dayHours];
          next[index] = e.target.value;
          setDayHours(next);
        }}
        disabled={isSaving}
      />
    </Field>
  ));
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-2.5 text-base font-semibold">Arbeitsstunden pro Wochentag</legend>
      <div className="grid grid-cols-1 gap-4 md:gap-4.5">
        {days.map((day, index) => {
          if (index % 2 !== 0) return null;
          const next = days[index + 1];
          return next ? (
            <FormPair key={WEEKDAY_LABELS[index]}>
              {day}
              {next}
            </FormPair>
          ) : (
            day
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground">
        0 bedeutet: kein Arbeitstag.
        {weeklyMinutes !== null && ` Summe: ${formatDuration(weeklyMinutes)} pro Woche.`}
      </p>
    </fieldset>
  );
}

export function WorkScheduleDialog({ recordId, schedule, onClose }: WorkScheduleFormInput) {
  const {
    validFrom,
    setValidFrom,
    dayHours,
    setDayHours,
    note,
    setNote,
    isSaving,
    error,
    validFromError,
    dayErrors,
    weeklyMinutes,
    handleSubmit,
  } = useWorkScheduleForm({ recordId, schedule, onClose });

  const fields = (
    <>
      <Field density="form" label="Gültig ab" htmlFor="schedule-valid-from" required error={validFromError}>
        <DatePicker
          ariaLabel="Gültig ab"
          value={validFrom ? new Date(`${validFrom}T00:00:00`) : undefined}
          onChange={(date) => setValidFrom(date ? toLocalDateString(date) : '')}
          disabled={isSaving}
        />
      </Field>
      <WorkScheduleDayHoursFields
        dayHours={dayHours}
        setDayHours={setDayHours}
        dayErrors={dayErrors}
        weeklyMinutes={weeklyMinutes}
        isSaving={isSaving}
      />
      <Field density="form" label="Notiz" htmlFor="schedule-note">
        <Input
          placeholder="z. B. Elternzeit-Teilzeit"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          disabled={isSaving}
        />
      </Field>
    </>
  );
  return (
    <DialogLayout
      open
      onOpenChange={(open) => !open && onClose(false)}
      size="md"
      title={schedule ? 'Wochenplan bearbeiten' : 'Wochenplan hinzufügen'}
      description="Wochenpläne gelten ab ihrem Datum. Frühere Zeiträume behalten die damals gültige Version."
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          onSubmit: (event) => void handleSubmit(event),
          submit: { label: 'Speichern', pending: isSaving, pendingLabel: 'Wird gespeichert…' },
          error,
          sections: [{ fields }],
        },
      }}
    />
  );
}
