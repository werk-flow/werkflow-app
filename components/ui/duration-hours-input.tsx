'use client';

import * as React from 'react';
import { Minus, Plus } from 'lucide-react';
import { useFieldContext } from '@/components/ui/field';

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

function DurationStepButtons({
  disabled,
  adjustByMinutes,
}: {
  disabled: boolean | undefined;
  adjustByMinutes: (deltaMinutes: number) => void;
}) {
  return (
    <div className="flex h-full shrink-0 border-l">
      <button
        type="button"
        onClick={() => adjustByMinutes(-30)}
        disabled={disabled}
        aria-label="Dauer um 30 Minuten verringern"
        className={plainButtonClassName(
          'flex h-full w-8 items-center justify-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none',
          'surface',
        )}
      >
        <Minus className="size-3.5" />
      </button>
      <button
        type="button"
        onClick={() => adjustByMinutes(30)}
        disabled={disabled}
        aria-label="Dauer um 30 Minuten erhöhen"
        className={plainButtonClassName(
          'flex h-full w-8 items-center justify-center border-l text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none',
          'surface',
        )}
      >
        <Plus className="size-3.5" />
      </button>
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

    return (
      <div
        className={cn(
          'flex h-9 w-full items-center overflow-hidden rounded-md border border-input bg-transparent shadow-xs transition-[color,box-shadow]',
          'has-[:focus-visible]:border-[var(--focus-indicator)]',
          'dark:bg-input/30',
          FIELD_WORKER_TARGET_CLASS,
          FIELD_WORKER_AUTO_HEIGHT_CLASS,
          disabled && 'cursor-not-allowed opacity-50',
          className,
        )}
      >
        <input
          {...props}
          id={id ?? field?.controlId}
          aria-describedby={ariaDescribedBy ?? field?.describedBy}
          aria-invalid={ariaInvalid ?? (field?.invalid || undefined)}
          aria-required={ariaRequired ?? (field?.required || undefined)}
          ref={ref}
          type="text"
          inputMode="decimal"
          value={value}
          onChange={(e) => onChange(sanitizeDecimalInput(e.target.value))}
          onBlur={(e) => {
            onChange(formatMinutesAsHoursInput(parseHoursInputToMinutes(e.target.value)));
            onBlur?.(e);
          }}
          onKeyDown={(e) => {
            if (!disabled && e.key === 'ArrowUp') {
              e.preventDefault();
              adjustByMinutes(30);
              return;
            }

            if (!disabled && e.key === 'ArrowDown') {
              e.preventDefault();
              adjustByMinutes(-30);
              return;
            }

            onKeyDown?.(e);
          }}
          disabled={disabled}
          className={cn(
            'h-full min-w-0 flex-1 bg-transparent px-3 text-base outline-none placeholder:text-muted-foreground md:text-sm',
            FIELD_WORKER_TARGET_CLASS,
          )}
        />

        <span className="border-l px-2 text-xs font-medium text-muted-foreground">Std.</span>

        <DurationStepButtons disabled={disabled} adjustByMinutes={adjustByMinutes} />
      </div>
    );
  },
);
