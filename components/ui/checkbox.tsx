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

export { Checkbox };
