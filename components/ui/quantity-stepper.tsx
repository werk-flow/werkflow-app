'use client';

import { Minus, Plus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useFieldContext } from '@/components/ui/field';
import { FORM_STEPPER_INPUT_CLASS, FormStepper } from '@/components/ui/form-stepper';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { formatDecimalDe, parseDecimalInput } from '@/lib/ui/decimal';

/**
 * Numeric quantity entry with large ± targets (44px, field-worker friendly)
 * and de-DE decimal handling. `min` may be negative (e.g. dispatch day
 * shifts); stepping never crosses it, typed input is clamped on step.
 * A form-density `Field` draws it as the form's one framed number.
 */
type QuantityStepperProps = {
  id?: string | undefined;
  value: string;
  onChange: (value: string) => void;
  unitLabel?: string | undefined;
  min?: number;
  step?: number;
  disabled?: boolean;
  className?: string;
};

function FormQuantityInput({
  id,
  value,
  onChange,
  disabled,
}: Pick<QuantityStepperProps, 'id' | 'value' | 'onChange' | 'disabled'>) {
  const field = useFieldContext();
  return (
    <input
      id={id ?? field?.controlId}
      aria-describedby={field?.describedBy}
      aria-invalid={field?.invalid || undefined}
      aria-required={field?.required || undefined}
      inputMode="decimal"
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
      className={cn(FORM_STEPPER_INPUT_CLASS, 'tabular-nums')}
    />
  );
}

export function QuantityStepper({
  id,
  value,
  onChange,
  unitLabel,
  min = 0,
  step = 1,
  disabled = false,
  className,
}: QuantityStepperProps) {
  const field = useFieldContext();
  const numericValue = parseDecimalInput(value);

  // Three fractional digits, the precision of every stored quantity
  // (`numeric(12,3)`), so stepping 0,125 by one gives 1,125 rather than 1,13.
  function update(nextValue: number) {
    onChange(formatDecimalDe(Math.max(min, Math.round(nextValue * 1000) / 1000), 3));
  }

  const decrease = {
    label: 'Menge verringern',
    onStep: () => update(numericValue - step),
    disabled: numericValue <= min,
  };
  const increase = { label: 'Menge erhöhen', onStep: () => update(numericValue + step) };

  if (field?.form)
    return (
      <FormStepper
        decrease={decrease}
        increase={increase}
        unit={unitLabel}
        disabled={disabled}
        invalid={field.invalid || undefined}
        className={className}
      >
        <FormQuantityInput id={id} value={value} disabled={disabled} onChange={onChange} />
      </FormStepper>
    );

  return (
    <div className={cn('space-y-2', className)}>
      <div className="grid grid-cols-[auto_1fr_auto] items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="icon"
          label={decrease.label}
          disabled={disabled || decrease.disabled}
          onClick={decrease.onStep}
        >
          <Minus className="size-4" />
        </Button>
        <div className="relative">
          <Input
            id={id}
            inputMode="decimal"
            value={value}
            disabled={disabled}
            onChange={(event) => onChange(event.target.value)}
            className="h-11 px-4 text-center text-xl font-bold tabular-nums"
          />
          {unitLabel && (
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
              {unitLabel}
            </span>
          )}
        </div>
        <Button
          type="button"
          variant="outline"
          size="icon"
          label={increase.label}
          disabled={disabled}
          onClick={increase.onStep}
        >
          <Plus className="size-4" />
        </Button>
      </div>
    </div>
  );
}
