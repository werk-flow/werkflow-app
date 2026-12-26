'use client';

import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { RowChoice, RowForm } from '@/lib/orders/billing-form';

// The fields every row of a billing step shares: its decision and, while it
// excludes, the reason.

/** A row's form as its fields edit it. */
export type RowFieldProps = {
  form: RowForm;
  errors: Readonly<Record<string, string>>;
  disabled: boolean;
  onChange: (form: RowForm) => void;
};

const CHOICE_LABELS: Record<RowChoice, string> = {
  skip: 'Nicht in diesem Schritt',
  billable: 'Abrechenbar',
  excluded: 'Ausschließen',
};

const CHOICES = Object.keys(CHOICE_LABELS).filter((choice): choice is RowChoice => choice in CHOICE_LABELS);

/** „Nicht in diesem Schritt“, „Abrechenbar“ or „Ausschließen“. */
export function ChoiceField({ id, form, errors, disabled, onChange }: RowFieldProps & { id: string }) {
  return (
    <Field density="form" label="Entscheidung" htmlFor={id} error={errors[id]}>
      <Select
        value={form.choice}
        disabled={disabled}
        onValueChange={(value) => {
          const choice = CHOICES.find((candidate) => candidate === value);
          if (choice) onChange({ ...form, choice });
        }}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {CHOICES.map((choice) => (
            <SelectItem key={choice} value={choice}>
              {CHOICE_LABELS[choice]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

/** An exclusion's reason, while the row excludes. */
export function ReasonField({ id, form, errors, disabled, onChange }: RowFieldProps & { id: string }) {
  if (form.choice !== 'excluded') return null;
  return (
    <Field density="form" label="Grund" htmlFor={id} required error={errors[id]}>
      <Input
        id={id}
        value={form.reason}
        maxLength={500}
        placeholder="z. B. Gewährleistung"
        disabled={disabled}
        onChange={(event) => onChange({ ...form, reason: event.target.value })}
      />
    </Field>
  );
}
