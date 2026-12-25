'use client';

import { JOB_PRIORITY_OPTIONS } from '@/components/auftraege/forms/job-form-options';
import { FormPair } from '@/components/shared/form-layout';
import { DatePicker } from '@/components/ui/date-picker';
import { Field } from '@/components/ui/field';
import { RadioGroup } from '@/components/ui/radio-group';
import { TimeInput } from '@/components/ui/time-input';
import { toLocalDateString } from '@/lib/utils';
import type { ConvertRequestForm } from './use-convert-request-form';

/** What only a job has: its priority and the optional planned date and time. */
export function ConvertRequestJobFields({ form }: { form: ConvertRequestForm }) {
  const { plannedDate, isLoading: disabled } = form;
  return (
    <>
      <Field density="form" label="Priorität" htmlFor="convert-priority">
        <RadioGroup
          options={JOB_PRIORITY_OPTIONS}
          value={form.priority}
          onChange={form.setPriority}
          disabled={disabled}
        />
      </Field>
      <FormPair>
        <Field density="form" label="Geplantes Datum" htmlFor="convert-date">
          <DatePicker
            ariaLabel="Geplantes Datum"
            value={
              plannedDate
                ? new Date(
                    Number(plannedDate.slice(0, 4)),
                    Number(plannedDate.slice(5, 7)) - 1,
                    Number(plannedDate.slice(8, 10)),
                  )
                : undefined
            }
            onChange={(date) => form.setPlannedDate(date ? toLocalDateString(date) : '')}
            disabled={disabled}
          />
        </Field>
        {/* A time belongs to a date; an undated job carries none. */}
        <Field density="form" label="Geplante Uhrzeit" htmlFor="convert-time">
          <TimeInput
            value={plannedDate ? form.plannedTime : ''}
            onChange={form.setPlannedTime}
            disabled={disabled || !plannedDate}
          />
        </Field>
      </FormPair>
      {!plannedDate && (
        <p className="text-xs text-muted-foreground">
          Ohne Datum bleibt der Auftrag ungeplant und steht unter „Aufträge“ bei den aktuellen Aufträgen. Dort
          planst du ihn später ein oder parkst ihn bewusst. Nichts wird automatisch terminiert.
        </p>
      )}
    </>
  );
}
