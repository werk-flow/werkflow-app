'use client';

import * as React from 'react';
import { Minus, Plus } from 'lucide-react';
import { formControlClass, useFieldContext } from '@/components/ui/field';

import { plainButtonClassName } from '@/components/ui/plain-button';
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

function DurationStep({
  increase = false,
  split,
  disabled,
  adjustByMinutes,
}: {
  increase?: boolean;
  split: boolean;
  disabled: boolean | undefined;
  adjustByMinutes: (deltaMinutes: number) => void;
}) {
  const Icon = increase ? Plus : Minus;
  return (
    <button
      type="button"
      onClick={() => adjustByMinutes(increase ? 30 : -30)}
      disabled={disabled}
      aria-label={increase ? 'Dauer um 30 Minuten erhöhen' : 'Dauer um 30 Minuten verringern'}
      className={plainButtonClassName(
        cn(
          'flex shrink-0 items-center justify-center text-muted-foreground transition-colors hover:bg-hover hover:text-foreground disabled:pointer-events-none',
          split ? 'aspect-square h-full min-h-11 md:min-h-0' : 'h-full w-8',
          !split && increase && 'border-l',
        ),
        'surface',
      )}
    >
      <Icon className={split ? 'size-4' : 'size-3.5'} />
    </button>
  );
}

function DurationFrame({
  steps,
  invalid,
  className,
  children,
}: {
  steps: React.ComponentProps<typeof DurationStep>;
  invalid: React.AriaAttributes['aria-invalid'];
  className: string | undefined;
  children: React.ReactElement;
}) {
  const { split, disabled } = steps;
  const decrease = <DurationStep {...steps} />;
  const increase = <DurationStep {...steps} increase />;
  return (
    <div
      aria-invalid={split ? invalid : undefined}
      className={cn(
        'flex h-9 w-full items-center rounded-md border border-input bg-background transition-[color,box-shadow]',
        'focus-field',
        FIELD_WORKER_TARGET_CLASS,
        !split && ['overflow-hidden', FIELD_WORKER_AUTO_HEIGHT_CLASS],
        split && [
          formControlClass(disabled, invalid),
          'h-11 gap-0.5 px-0 font-bold text-base aria-invalid:border-destructive md:h-9',
        ],
        disabled && !split && 'cursor-not-allowed opacity-50',
        className,
      )}
    >
      {split && decrease}
      {children}
      <span className={split ? 'mr-1 ml-0.5' : 'border-l px-2 text-xs font-medium text-muted-foreground'}>
        Std.
      </span>
      {split ? (
        increase
      ) : (
        <div className="flex h-full shrink-0 border-l">
          {decrease}
          {increase}
        </div>
      )}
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
    const adjustByMinutes = (deltaMinutes: number) => {
      const currentMinutes = parseHoursInputToMinutes(value) ?? 0;
      const nextMinutes = Math.max(0, currentMinutes + deltaMinutes);
      onChange(nextMinutes === 0 ? '' : formatMinutesAsHoursInput(nextMinutes));
    };

    const split = field?.form ?? false;
    const steps = { split, disabled, adjustByMinutes };
    const invalid = ariaInvalid ?? (field?.invalid || undefined);
    return (
      <DurationFrame steps={steps} invalid={invalid} className={className}>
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
            onChange(formatMinutesAsHoursInput(parseHoursInputToMinutes(value)));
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
          className={cn(
            'h-full min-w-0 bg-transparent text-base outline-none placeholder:text-muted-foreground md:text-sm',
            split
              ? 'field-sizing-content ml-1 max-w-40 text-right min-w-5 md:text-action'
              : ['flex-1 px-3', FIELD_WORKER_TARGET_CLASS],
          )}
        />
      </DurationFrame>
    );
  },
);
