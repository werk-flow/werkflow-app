'use client';

import { DatePicker } from '@/components/ui/date-picker';
import { Field } from '@/components/ui/field';
import { ListCheckbox } from '@/components/ui/list-checkbox';
import { cn, toLocalDateString } from '@/lib/utils';

// The fields the person's own absence dialogs share. A day is an ISO date, empty while none is chosen.

export function AbsenceDateField({
  id,
  label,
  value,
  onChange,
  error,
  disabled,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error: string | null | undefined;
  disabled: boolean;
}) {
  return (
    <Field density="form" label={label} htmlFor={id} required error={error}>
      <DatePicker
        ariaLabel={label}
        value={value ? new Date(`${value}T00:00:00`) : undefined}
        onChange={(date) => onChange(date ? toLocalDateString(date) : '')}
        disabled={disabled}
      />
    </Field>
  );
}

/** A yes or no. The box and its words are one target, a finger's height on the phone. */
export function AbsenceCheckbox({
  id,
  label,
  checked,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled: boolean;
}) {
  return (
    <label
      className={cn(
        'flex min-h-11 items-center gap-2 text-sm md:min-h-0',
        disabled && 'text-muted-foreground',
      )}
    >
      <ListCheckbox
        id={id}
        checked={checked}
        onCheckedChange={(next) => onChange(next === true)}
        disabled={disabled}
      />
      {label}
    </label>
  );
}

/** Half a day needs a single day; until then the box says so and stays empty. */
export function HalfDayCheckbox({
  id,
  label,
  isSingleDay,
  checked,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  isSingleDay: boolean;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled: boolean;
}) {
  return (
    <AbsenceCheckbox
      id={id}
      label={isSingleDay ? label : `${label} – nur bei einem einzelnen Tag`}
      checked={checked && isSingleDay}
      onChange={onChange}
      disabled={disabled || !isSingleDay}
    />
  );
}
