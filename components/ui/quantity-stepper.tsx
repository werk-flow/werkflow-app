'use client';

import { useDialogChange } from '@/components/ui/open-dialog-context';
import type { ClassValue } from 'clsx';
import type { ComponentProps, MouseEvent, ReactElement } from 'react';
import { Minus, Plus, type LucideIcon } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { formControlClass, useFieldContext } from '@/components/ui/field';
import { FIELD_WORKER_TARGET_CLASS } from '@/components/ui/field-worker-targets';
import { plainButtonClassName } from '@/components/ui/plain-button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { formatDecimalDe, parseDecimalInput } from '@/lib/ui/decimal';

type Step = { label: string; onStep: () => void; disabled?: boolean };

/** The number's own input inside a `FormStepper`: as wide as its digits. */
export const FORM_STEPPER_INPUT_CLASS =
  'h-full bg-transparent text-base outline-none placeholder:text-muted-foreground field-sizing-content ml-1 max-w-40 text-right min-w-5 md:text-action';

/**
 * One step of a number field, up or down. `look` sizes it for its frame.
 * A step at its limit keeps its presses: let through, a tap near the number opens the phone's keyboard.
 */
export function StepButton({
  icon: Icon,
  step,
  disabled = false,
  look,
  iconSize = 'size-4',
}: {
  icon: LucideIcon;
  step: Step;
  disabled?: boolean | undefined;
  look: ClassValue;
  iconSize?: string;
}) {
  const off = disabled || step.disabled;
  return (
    <button
      type="button"
      onClick={step.onStep}
      disabled={off}
      aria-label={step.label}
      className={plainButtonClassName(
        cn(
          // Its hover stays clear of the ring that a focused, refused frame draws inside its edge.
          'flex shrink-0 items-center justify-center rounded-md bg-clip-content p-1 text-muted-foreground transition-colors',
          off ? 'cursor-not-allowed' : 'hover:bg-hover hover:text-foreground',
          look,
        ),
        'surface',
      )}
    >
      <Icon className={iconSize} />
    </button>
  );
}

/** A press on the unit or the free end of the frame puts the cursor after the number. */
function focusNumber(event: MouseEvent<HTMLDivElement>): void {
  if (!(event.target instanceof Element) || event.target.closest('button, input')) return;
  const input = event.currentTarget.querySelector('input');
  if (!input) return;
  event.preventDefault();
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}

/** A number in a form field: one frame with the step down, the digits, their unit and the step up. */
export function FormStepper({
  decrease,
  increase,
  unit,
  disabled = false,
  invalid,
  className,
  children,
}: {
  decrease: Step;
  increase: Step;
  unit?: string | undefined;
  disabled?: boolean | undefined;
  invalid: ComponentProps<'input'>['aria-invalid'];
  className?: string | undefined;
  /** The input, in `FORM_STEPPER_INPUT_CLASS`. */
  children: ReactElement;
}): ReactElement {
  // A disabled field mutes the whole frame; at its limit only that step fades.
  const look = ['aspect-square h-full min-h-11 md:min-h-0', !disabled && 'disabled:opacity-50'];
  return (
    <div
      role="presentation"
      onMouseDown={focusNumber}
      className={cn(
        'flex w-full items-center rounded-md border border-input bg-card transition-[color,box-shadow] focus-field',
        FIELD_WORKER_TARGET_CLASS,
        formControlClass(disabled, invalid),
        'h-11 gap-0.5 px-0 font-bold text-base md:h-9',
        className,
      )}
    >
      <StepButton icon={Minus} step={decrease} disabled={disabled} look={look} />
      {children}
      {unit && <span className="mr-1 ml-0.5">{unit}</span>}
      <StepButton icon={Plus} step={increase} disabled={disabled} look={look} />
    </div>
  );
}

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
      placeholder="0"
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
  const commit = useDialogChange(value, onChange);
  const numericValue = parseDecimalInput(value);

  // Three fractional digits, the precision of every stored quantity
  // (`numeric(12,3)`), so stepping 0,125 by one gives 1,125 rather than 1,13.
  function update(nextValue: number) {
    commit(formatDecimalDe(Math.max(min, Math.round(nextValue * 1000) / 1000), 3));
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
