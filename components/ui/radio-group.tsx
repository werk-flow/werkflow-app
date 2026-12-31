'use client';

import { useId } from 'react';
import { useFieldContext } from '@/components/ui/field';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import { cn } from '@/lib/utils';

/** Native radios share a name, so Tab visits the group once and arrows change the selection. */
export function RadioGroup<Value extends string>({
  options,
  value,
  onChange,
  disabled = false,
  stacked,
}: {
  options: readonly { value: Value; label: string; disabled?: boolean }[];
  value: NoInfer<Value>;
  onChange: (value: Value) => void;
  disabled?: boolean;
  /** One option per line, at every width or only on a phone. */
  stacked?: true | 'phone';
}) {
  const field = useFieldContext();
  const name = useId();
  const focusTarget =
    options.find((option) => option.value === value && !option.disabled) ??
    options.find((option) => !option.disabled);
  return (
    <div
      role="radiogroup"
      aria-labelledby={field?.labelId}
      aria-describedby={field?.describedBy}
      aria-required={field?.required || undefined}
      aria-invalid={field?.invalid || undefined}
      className={cn(
        'flex min-w-0 gap-y-1',
        stacked === true ? 'flex-col items-start' : 'flex-wrap items-center gap-x-4.5',
        stacked === 'phone' && 'max-md:flex-col max-md:items-stretch',
      )}
    >
      {options.map((option) => {
        const selected = value === option.value;
        const locked = disabled || option.disabled;
        return (
          <label
            key={option.value}
            data-press-feedback={locked ? undefined : ''}
            className={cn(
              '-mx-1 flex min-h-11 items-center gap-2.5 rounded-md px-1 text-action select-none md:min-h-9',
              locked ? 'text-muted-foreground' : ['cursor-pointer', PRESS_FEEDBACK_CLASS],
            )}
          >
            <span className="relative grid shrink-0 place-items-center">
              <input
                type="radio"
                name={name}
                id={option === focusTarget ? field?.controlId : undefined}
                tabIndex={option === focusTarget ? 0 : -1}
                aria-label={option.label}
                value={option.value}
                checked={selected}
                disabled={locked}
                onChange={() => onChange(option.value)}
                className={cn(
                  'size-4.5 appearance-none rounded-full border focus-control',
                  PRESS_FEEDBACK_CLASS,
                  locked
                    ? 'border-border bg-muted'
                    : selected
                      ? 'border-control bg-control press-primary'
                      : 'border-input bg-card',
                )}
              />
              {selected && (
                <span
                  className={cn(
                    'pointer-events-none absolute size-1.75 rounded-full',
                    locked ? 'bg-muted-foreground' : 'bg-control-mark',
                  )}
                />
              )}
            </span>
            {option.label}
          </label>
        );
      })}
    </div>
  );
}
