'use client';

import { useState } from 'react';
import { FormPair } from '@/components/shared/form-pair';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { DatePicker } from '@/components/ui/date-picker';
import { Field } from '@/components/ui/field';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { TimeInput } from '@/components/ui/time-input';
import { absencesNotLoadedHint, withAbsenceMarks } from '@/lib/calendar/absence-marks';
import type { CalendarBoardRow } from '@/lib/calendar/board';
import type { CalendarJob } from '@/lib/jobs/types';
import { toLocalDateString } from '@/lib/utils';
import { useBoardAbsences } from './board-absences-context';

interface ScheduleParkedDialogProps {
  job: CalendarJob;
  rows: readonly CalendarBoardRow[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSchedule: (input: { date: string; time: string | undefined; row: CalendarBoardRow | null }) => void;
}

/** The person picker, with who is away on the chosen day from the calendar window's capacity days. */
function ScheduleParkedPersonField({
  rows,
  date,
  value,
  onChange,
}: {
  rows: readonly CalendarBoardRow[];
  date: string;
  value: string;
  onChange: (recordId: string) => void;
}) {
  const absences = useBoardAbsences();
  return (
    <Field
      density="form"
      label="Mitarbeiter"
      htmlFor="schedule-parked-person"
      description={absencesNotLoadedHint(absences, date)}
    >
      <SearchableSelect
        id="schedule-parked-person"
        value={value}
        onChange={onChange}
        options={withAbsenceMarks(
          rows.map((row) => ({ value: row.employeeRecordId, label: row.displayName })),
          absences,
          date,
        )}
        placeholder="Bisherige Zuweisung behalten"
        allowNone
        noneLabel="Bisherige Zuweisung behalten"
        ariaLabel="Mitarbeiter"
        searchPlaceholder="Mitarbeiter suchen …"
        emptyMessage="Keine Mitarbeiter gefunden"
      />
    </Field>
  );
}

/** „Einplanen am …": the keyboard route from the Parkplatz onto the calendar (P1-24a, criterion 33). */
export function ScheduleParkedDialog({
  job,
  rows,
  open,
  onOpenChange,
  onSchedule,
}: ScheduleParkedDialogProps) {
  const [date, setDate] = useState<Date | undefined>(undefined);
  const [time, setTime] = useState('');
  const [recordId, setRecordId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const dateIso = date ? toLocalDateString(date) : '';

  const fields = (
    <>
      <FormPair>
        <Field
          density="form"
          label="Datum"
          htmlFor="schedule-parked-date"
          required
          error={error ?? undefined}
        >
          <DatePicker
            id="schedule-parked-date"
            value={date}
            onChange={(next) => {
              setDate(next);
              setError(null);
            }}
            ariaLabel="Datum"
          />
        </Field>
        <Field
          density="form"
          label="Uhrzeit"
          htmlFor="schedule-parked-time"
          description="Leer lassen für einen ganztägigen Termin."
        >
          <TimeInput id="schedule-parked-time" value={time} onChange={setTime} />
        </Field>
      </FormPair>
      {rows.length > 0 && (
        <ScheduleParkedPersonField rows={rows} date={dateIso} value={recordId} onChange={setRecordId} />
      )}
    </>
  );
  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      size="md"
      title="Auftrag einplanen"
      description={`${job.title} verlässt den Parkplatz und landet am gewählten Tag.`}
      state={{
        kind: 'form',
        cancel: false,
        secondaryAction: { label: 'Abbrechen', onClick: () => onOpenChange(false) },
        form: {
          kind: 'ready',
          sections: [{ fields }],
          onSubmit: (event) => {
            event.preventDefault();
            if (!date) {
              const message = 'Bitte wähle ein Datum.';
              setError(message);
              focusFirstInvalidField({ 'schedule-parked-date': message });
              return;
            }
            onSchedule({
              date: dateIso,
              time: time || undefined,
              row: rows.find((row) => row.employeeRecordId === recordId) ?? null,
            });
          },
          submit: { label: 'Einplanen', pending: false },
        },
      }}
    />
  );
}
