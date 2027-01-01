'use client';

import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { DatePicker } from '@/components/ui/date-picker';
import { FormPair } from '@/components/shared/form-layout';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { EMPLOYMENT_TYPES, EMPLOYMENT_TYPE_LABELS } from '@/lib/personnel/types';
import { toLocalDateString } from '@/lib/utils';
import {
  useEmploymentConditionForm,
  type EmploymentConditionFormInput,
} from './use-employment-condition-form';

type EmploymentConditionForm = ReturnType<typeof useEmploymentConditionForm>;

function ConditionStartFields({ form }: { form: EmploymentConditionForm }) {
  const { validFrom, setValidFrom, employmentType, setEmploymentType, isSaving, fieldErrors } = form;
  return (
    <FormPair>
      <Field
        density="form"
        label="Gültig ab"
        htmlFor="condition-valid-from"
        required
        error={fieldErrors.validFrom}
      >
        <DatePicker
          ariaLabel="Gültig ab"
          value={validFrom ? new Date(`${validFrom}T00:00:00`) : undefined}
          onChange={(date) => setValidFrom(date ? toLocalDateString(date) : '')}
          disabled={isSaving}
        />
      </Field>
      <Field density="form" label="Beschäftigungsart" htmlFor="condition-type" required>
        <Select
          value={employmentType}
          onValueChange={(value) => {
            const nextType = EMPLOYMENT_TYPES.find((type) => type === value);
            if (nextType) setEmploymentType(nextType);
          }}
          disabled={isSaving}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {EMPLOYMENT_TYPES.map((type) => (
              <SelectItem key={type} value={type}>
                {EMPLOYMENT_TYPE_LABELS[type]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    </FormPair>
  );
}

function EmploymentConditionFields({ form }: { form: EmploymentConditionForm }) {
  const { weeklyHours, setWeeklyHours, vacationDays, setVacationDays, note, setNote, isSaving, fieldErrors } =
    form;
  return (
    <>
      <ConditionStartFields form={form} />
      <FormPair>
        <Field
          density="form"
          label="Wochenstunden"
          htmlFor="condition-weekly-hours"
          error={fieldErrors.weeklyHours}
        >
          <Input
            inputMode="decimal"
            placeholder="z. B. 40"
            value={weeklyHours}
            onChange={(e) => setWeeklyHours(e.target.value)}
            disabled={isSaving}
          />
        </Field>
        <Field
          density="form"
          label="Urlaubstage/Jahr"
          htmlFor="condition-vacation-days"
          error={fieldErrors.vacationDays}
        >
          <Input
            inputMode="decimal"
            placeholder="z. B. 30"
            value={vacationDays}
            onChange={(e) => setVacationDays(e.target.value)}
            disabled={isSaving}
          />
        </Field>
      </FormPair>
      <Field density="form" label="Notiz" htmlFor="condition-note">
        <Textarea
          placeholder="z. B. Probezeit bis 30.09."
          value={note}
          onChange={(e) => setNote(e.target.value)}
          disabled={isSaving}
        />
      </Field>
    </>
  );
}

export function EmploymentConditionDialog({
  recordId,
  condition,
  onCorrected,
  onClose,
}: EmploymentConditionFormInput) {
  const form = useEmploymentConditionForm({ recordId, condition, onCorrected, onClose });
  const { isSaving, handleSubmit } = form;

  return (
    <DialogLayout
      open
      onOpenChange={(open) => !open && onClose(false)}
      size="md"
      title={condition ? 'Kondition bearbeiten' : 'Kondition hinzufügen'}
      description="Konditionen gelten ab ihrem Datum. Frühere Zeiträume behalten die damals gültige Version."
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          onSubmit: (event) => void handleSubmit(event),
          submit: { label: 'Speichern', pending: isSaving, pendingLabel: 'Wird gespeichert…' },
          error: form.error,
          sections: [{ fields: <EmploymentConditionFields form={form} /> }],
        },
      }}
    />
  );
}
