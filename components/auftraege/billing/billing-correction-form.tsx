'use client';

import { useState } from 'react';

import { SectionTitle } from '@/components/shared/section-title';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { heldBalance, parseCorrectionForm, quantityLabel, rowFieldId } from '@/lib/orders/billing-form';
import type { BillingStep, SaveBillingStepInput } from '@/lib/orders/billing-types';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

/** The review's step save (`useStepSave` in billing-review-content.tsx), which the correction submits through. */
type CorrectionSave = {
  save: (step: Pick<SaveBillingStepInput, 'positions' | 'correction'>) => Promise<void>;
  isPending: boolean;
  error: string | null;
  setError: (error: string | null) => void;
};

type HeldPosition = BillingStep['positions'][number];

const NOTHING_HELD = (
  <EmptyState
    size="compact"
    title="Keine Position mehr zum Zurücknehmen."
    reason="Alles aus diesem Schritt ist schon zurückgenommen."
    done
  />
);

function HeldPositionRow({
  position,
  thousandths,
  value,
  error,
  disabled,
  onChange,
}: {
  position: HeldPosition;
  thousandths: number;
  value: string;
  error: string | undefined;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div className="grid gap-2 border-t pt-3 text-sm sm:grid-cols-2 sm:items-end">
      <p className="wrap-anywhere">
        <span className="font-medium">{[position.name, position.detail].filter(Boolean).join(' · ')}</span>
        <span className="block text-muted-foreground">
          {`${position.decision === 'billable' ? 'Abrechenbar' : 'Ausgeschlossen'} ${quantityLabel(thousandths, position.unitLabel)}`}
        </span>
      </p>
      <Field
        label={`Zurücknehmen (${position.unitLabel})`}
        htmlFor={rowFieldId(position.id, 'quantity')}
        error={error}
      >
        <Input
          id={rowFieldId(position.id, 'quantity')}
          inputMode="decimal"
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        />
      </Field>
    </div>
  );
}

/** A correction step: what each position of the step still holds, handed back in part or whole. */
export function CorrectionForm({
  steps,
  step,
  stepSave,
  onClose,
}: {
  steps: readonly BillingStep[];
  step: BillingStep;
  stepSave: CorrectionSave;
  onClose: () => void;
}) {
  // Only what a position still holds after earlier corrections can be handed back.
  const held = step.positions
    .map((position) => ({ position, thousandths: heldBalance(steps, step, position).thousandths }))
    .filter((entry) => entry.thousandths !== 0);
  const [handBack, setHandBack] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { save, isPending, error, setError } = stepSave;
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = parseCorrectionForm(steps, step, handBack);
    const first = held[0]?.position;
    const fieldErrors: Record<string, string> = parsed.ok
      ? parsed.value.length === 0 && first
        ? { [rowFieldId(first.id, 'quantity')]: 'Gib an, was du zurücknimmst.' }
        : {}
      : parsed.errors;
    setErrors(fieldErrors);
    if (focusFirstInvalidField(fieldErrors) || !parsed.ok) return;
    setError(null);
    void save({ positions: [], correction: { stepId: step.id, handBack: parsed.value } });
  };
  return (
    <form onSubmit={submit} noValidate className="space-y-3 rounded-lg border bg-card p-4 shadow-xs">
      <SectionTitle>{`Korrektur zu Schritt ${step.number}`}</SectionTitle>
      <p className="text-sm text-muted-foreground">
        Die Korrektur ist ein neuer Schritt. Was du zurücknimmst, ist danach wieder offen.
      </p>
      {held.length === 0 && NOTHING_HELD}
      {held.map(({ position, thousandths }) => (
        <HeldPositionRow
          key={position.id}
          position={position}
          thousandths={thousandths}
          value={handBack[position.id] ?? ''}
          error={errors[rowFieldId(position.id, 'quantity')]}
          disabled={isPending}
          onChange={(value) => setHandBack((current) => ({ ...current, [position.id]: value }))}
        />
      ))}
      <ErrorText>{error}</ErrorText>
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose} disabled={isPending}>
          Abbrechen
        </Button>
        <Button type="submit" pending={isPending} disabled={isPending}>
          Korrektur speichern
        </Button>
      </div>
    </form>
  );
}
