'use client';

import { useDialogChange } from '@/components/ui/open-dialog-context';
import * as React from 'react';
import { Minus, Plus } from 'lucide-react';
import { useFieldContext } from '@/components/ui/field';
import { FORM_STEPPER_INPUT_CLASS, FormStepper, StepButton } from '@/components/ui/quantity-stepper';

import {
  FIELD_WORKER_TARGET_CLASS,
  FIELD_WORKER_AUTO_HEIGHT_CLASS,
} from '@/components/ui/field-worker-targets';
import { cn } from '@/lib/utils';
import { formatMinutesAsHoursInput, parseHoursInputToMinutes } from '@/lib/jobs/planned-working';
import { sanitizeDecimalInput } from '@/lib/ui/decimal';

interface DurationHoursInputProps
  extends Omit<React.ComponentProps<'input'>, 'onChange' | 'value' | 'type' | 'defaultValue'> {
  value: string;
  onChange: (value: string) => void;
}

type DurationFrameProps = {
  steps: Pick<React.ComponentProps<typeof FormStepper>, 'decrease' | 'increase'>;
  disabled: boolean | undefined;
  invalid: React.AriaAttributes['aria-invalid'];
  className: string | undefined;
  children: React.ReactElement;
};

/** The frame outside a form-density field: both steps together at its end. */
function DurationFrame({ steps, disabled, invalid, className, children }: DurationFrameProps) {
  return (
    <div
      className={cn(
        'flex h-9 w-full items-center rounded-md border border-input bg-background transition-[color,box-shadow]',
        'focus-field',
        FIELD_WORKER_TARGET_CLASS,
        'overflow-hidden',
        FIELD_WORKER_AUTO_HEIGHT_CLASS,
        disabled && 'cursor-not-allowed opacity-50',
        (invalid === true || invalid === 'true') && 'border-destructive',
        className,
      )}
    >
      {children}
      <span className="border-x px-2 text-xs font-medium text-muted-foreground">Std.</span>
      <div className="flex h-full shrink-0">
        <StepButton
          icon={Minus}
          iconSize="size-3.5"
          step={steps.decrease}
          disabled={disabled}
          look="h-full w-8"
        />
        <StepButton
          icon={Plus}
          iconSize="size-3.5"
          step={steps.increase}
          disabled={disabled}
          look="h-full w-8"
        />
      </div>
    </div>
  );
}

export const DurationHoursInput = React.forwardRef<HTMLInputElement, DurationHoursInputProps>(
  function DurationHoursInput(
    {
      className,
      value,
      onChange,
      disabled,
      onBlur,
      onKeyDown,
      id,
      'aria-describedby': ariaDescribedBy,
      'aria-invalid': ariaInvalid,
      'aria-required': ariaRequired,
      ...props
    },
    ref,
  ) {
    const field = useFieldContext();
    const commit = useDialogChange(value, onChange);
    const adjustByMinutes = (deltaMinutes: number) => {
      const currentMinutes = parseHoursInputToMinutes(value) ?? 0;
      const nextMinutes = Math.max(0, currentMinutes + deltaMinutes);
      commit(nextMinutes === 0 ? '' : formatMinutesAsHoursInput(nextMinutes));
    };

    const form = field?.form ?? false;
    const steps = {
      decrease: { label: 'Dauer um 30 Minuten verringern', onStep: () => adjustByMinutes(-30) },
      increase: { label: 'Dauer um 30 Minuten erhöhen', onStep: () => adjustByMinutes(30) },
    };
    const invalid = ariaInvalid ?? (field?.invalid || undefined);
    const input = (
      <input
        {...props}
        id={id ?? field?.controlId}
        aria-describedby={ariaDescribedBy ?? field?.describedBy}
        aria-invalid={invalid}
        aria-required={ariaRequired ?? (field?.required || undefined)}
        ref={ref}
        type="text"
        inputMode="decimal"
        value={value.replace('.', ',')}
        onChange={(e) => onChange(sanitizeDecimalInput(e.target.value))}
        onBlur={(e) => {
          // Leaving the field is no edit: callers stop their own suggestion at the first change.
          const normalized = formatMinutesAsHoursInput(parseHoursInputToMinutes(value));
          if (normalized !== value) onChange(normalized);
          onBlur?.(e);
        }}
        onKeyDown={(e) => {
          if (!disabled && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
            e.preventDefault();
            adjustByMinutes(e.key === 'ArrowUp' ? 30 : -30);
            return;
          }

          onKeyDown?.(e);
        }}
        disabled={disabled}
        className={
          form
            ? FORM_STEPPER_INPUT_CLASS
            : cn(
                'h-full min-w-0 flex-1 bg-transparent px-3 text-base outline-none placeholder:text-muted-foreground md:text-sm',
                FIELD_WORKER_TARGET_CLASS,
              )
        }
      />
    );
    return form ? (
      <FormStepper {...steps} unit="Std." disabled={disabled} invalid={invalid} className={className}>
        {input}
      </FormStepper>
    ) : (
      <DurationFrame steps={steps} disabled={disabled} invalid={invalid} className={className}>
        {input}
      </DurationFrame>
    );
  },
);
