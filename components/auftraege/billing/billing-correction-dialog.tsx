'use client';

import { useState } from 'react';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { FormPair } from '@/components/shared/form-body';
import { StaleRegion } from '@/components/shared/stale-region';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { heldBalance, parseCorrectionForm, quantityLabel, rowFieldId } from '@/lib/orders/billing-form';
import type { BillingStep } from '@/lib/orders/billing-types';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import type { ReviewRead } from './billing-review-content';
import { BillingHeldPositions } from './billing-row';
import type { StepSave } from './billing-step-form';

const STALE_REASON = 'Du kannst die Korrektur speichern, sobald die Angaben wieder aktuell sind.';

type HeldPosition = { position: BillingStep['positions'][number]; thousandths: number };

function HeldPositionRow({
  position,
  thousandths,
  value,
  error,
  disabled,
  onChange,
}: HeldPosition & {
  value: string;
  error: string | undefined;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <FormPair>
      <div className="wrap-anywhere">
        <p className="text-sm font-semibold">
          {[position.name, position.detail].filter(Boolean).join(' · ')}
        </p>
        <p className="text-action text-muted-foreground">
          {`${position.decision === 'billable' ? 'Abrechenbar' : 'Ausgeschlossen'} ${quantityLabel(thousandths, position.unitLabel)}`}
        </p>
      </div>
      <Field
        density="form"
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
    </FormPair>
  );
}

/** After a failed refresh the entries stay, inert, beside the retry. */
function HeldPositions({
  read,
  held,
  handBack,
  errors,
  disabled,
  onChange,
}: {
  read: ReviewRead;
  held: readonly HeldPosition[];
  handBack: Readonly<Record<string, string>>;
  errors: Readonly<Record<string, string>>;
  disabled: boolean;
  onChange: (positionId: string, value: string) => void;
}) {
  return (
    <StaleRegion stale={read.stale} onRetry={read.onRetry}>
      <BillingHeldPositions>
        {held.map(({ position, thousandths }) => (
          <HeldPositionRow
            key={position.id}
            position={position}
            thousandths={thousandths}
            value={handBack[position.id] ?? ''}
            error={errors[rowFieldId(position.id, 'quantity')]}
            disabled={disabled}
            onChange={(value) => onChange(position.id, value)}
          />
        ))}
      </BillingHeldPositions>
    </StaleRegion>
  );
}

/** The errors of the fields; the first one asks for an entry when the office typed none. */
function correctionErrors(
  parsed: ReturnType<typeof parseCorrectionForm>,
  first: HeldPosition | undefined,
): Record<string, string> {
  if (!parsed.ok) return parsed.errors;
  if (parsed.value.length > 0 || !first) return {};
  return { [rowFieldId(first.position.id, 'quantity')]: 'Gib an, was du zurücknimmst.' };
}

/**
 * A correction step: what each position of the step still holds, handed back in part or whole. It
 * mounts per opening, over the open step, which keeps what the office typed there.
 */
export function CorrectionDialog({
  steps,
  step,
  stepSave,
  read,
  open,
  onOpenChange,
}: {
  steps: readonly BillingStep[];
  step: BillingStep;
  stepSave: StepSave;
  read: ReviewRead;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  // Only what a position still holds after earlier corrections can be handed back.
  const held = step.positions
    .map((position) => ({ position, thousandths: heldBalance(steps, step, position).thousandths }))
    .filter((entry) => entry.thousandths !== 0);
  const [handBack, setHandBack] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { save, repeat, isPending, error } = stepSave;
  const submit = () => {
    const input = { stepId: step.id, handBack };
    const parsed = parseCorrectionForm(steps, step, handBack);
    // The correction of a lost answer may have handed back what the fields check against.
    if (!(parsed.ok && parsed.value.length > 0) && repeat(input)) return;
    const fieldErrors = correctionErrors(parsed, held[0]);
    setErrors(fieldErrors);
    if (focusFirstInvalidField(fieldErrors) || !parsed.ok) return;
    void save(input, { positions: [], correction: { stepId: step.id, handBack: parsed.value } });
  };
  return (
    <DialogLayout
      open={open}
      size="form"
      onOpenChange={onOpenChange}
      title={`Korrektur zu Schritt ${step.number}`}
      description="Die Korrektur ist ein neuer Schritt. Was du zurücknimmst, ist danach wieder offen."
      showDescriptionOnPhone
      state={
        // The own save empties the list just before the dialog closes: no other state in between.
        held.length === 0 && !isPending
          ? {
              kind: 'empty',
              empty: {
                size: 'compact',
                title: 'Keine Position mehr zum Zurücknehmen.',
                reason: 'Alles aus diesem Schritt ist schon zurückgenommen.',
                done: true,
              },
            }
          : {
              kind: 'form',
              form: {
                kind: 'ready',
                onSubmit: submit,
                submit: {
                  label: 'Korrektur speichern',
                  pending: isPending,
                  ...(read.stale && { blockedReason: STALE_REASON }),
                },
                error,
                sections: [
                  {
                    fields: (
                      <HeldPositions
                        read={read}
                        held={held}
                        handBack={handBack}
                        errors={errors}
                        disabled={isPending}
                        onChange={(id, value) => setHandBack((current) => ({ ...current, [id]: value }))}
                      />
                    ),
                  },
                ],
              },
            }
      }
    />
  );
}
