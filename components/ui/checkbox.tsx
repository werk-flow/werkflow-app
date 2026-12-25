'use client';

import * as React from 'react';
import { CheckIcon } from 'lucide-react';
import * as CheckboxPrimitive from '@radix-ui/react-checkbox';

import { cn } from '@/lib/utils';
import { FIELD_WORKER_TARGET_CLASS } from '@/components/ui/field-worker-targets';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';

export const CHECKBOX_CLASS =
  'peer relative size-4 shrink-0 rounded-xs border border-input bg-background transition-shadow outline-none focus-control disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive data-[state=checked]:border-control data-[state=checked]:bg-control data-[state=checked]:text-control-mark';
export const CHECKBOX_INDICATOR_CLASS =
  'absolute inset-0 grid place-content-center text-current transition-none';

function Checkbox({ className, ...props }: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        CHECKBOX_CLASS,
        FIELD_WORKER_TARGET_CLASS,
        PRESS_FEEDBACK_CLASS,
        'field-checkbox-target',
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator data-slot="checkbox-indicator" className={CHECKBOX_INDICATOR_CLASS}>
        <CheckIcon className="size-3.5" />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

/** The click ticks; React wants a change handler beside `checked`. */
const noChange = () => undefined;

/**
 * The tick of a checklist row, a size larger on the phone. It is the browser's own checkbox, so the
 * row's label is its target and a long list adds one element per row.
 *
 * It listens to the click, which a label's press and the space bar also send. A press before the page is
 * hydrated has already flipped the box when React takes it over, so React sees no change and drops it.
 * React also keeps a box flipped before its script ran, or restored by the browser after a reload; nobody
 * hears of that one, so the box goes back to its row's state.
 */
function ChecklistCheckbox({
  checked,
  disabled,
  onTick,
  ...props
}: Omit<
  React.ComponentProps<'input'>,
  'ref' | 'type' | 'checked' | 'className' | 'onChange' | 'onClick' | 'readOnly'
> & {
  checked: boolean;
  onTick?: (() => void) | undefined;
}) {
  return (
    <span className="relative grid min-h-5 place-items-center">
      <input
        ref={(box) => {
          if (box) box.checked = checked;
        }}
        type="checkbox"
        data-slot="checkbox"
        checked={checked}
        onChange={noChange}
        onClick={onTick}
        disabled={disabled}
        className={cn(
          'list-check size-5.5 appearance-none rounded-sm border focus-control sm:size-4.5 sm:rounded-xs',
          PRESS_FEEDBACK_CLASS,
          disabled
            ? 'border-border bg-muted'
            : checked
              ? 'border-control bg-control press-primary'
              : 'border-input bg-background',
        )}
        {...props}
      />
      {checked && (
        <CheckIcon
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute size-3.5 [stroke-width:3]',
            disabled ? 'text-muted-foreground' : 'text-control-mark',
          )}
        />
      )}
    </span>
  );
}

export { Checkbox, ChecklistCheckbox };
