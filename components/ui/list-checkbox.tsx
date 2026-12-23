'use client';

import type * as React from 'react';
import { CheckIcon, Minus } from 'lucide-react';
import * as CheckboxPrimitive from '@radix-ui/react-checkbox';

import { cn } from '@/lib/utils';
import { CHECKBOX_CLASS, CHECKBOX_INDICATOR_CLASS } from '@/components/ui/checkbox';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';

function ListMark(props: React.ComponentProps<'span'> & { 'data-state'?: string }) {
  const Mark = props['data-state'] === 'indeterminate' ? Minus : CheckIcon;
  return (
    <span {...props}>
      <Mark className="size-3" />
    </span>
  );
}

export function ListCheckbox({ className, ...props }: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(CHECKBOX_CLASS, PRESS_FEEDBACK_CLASS, 'list-check size-4.5', className)}
      {...props}
    >
      <span
        aria-hidden="true"
        className="absolute left-1/2 top-1/2 size-11 -translate-x-1/2 -translate-y-1/2"
      />
      <CheckboxPrimitive.Indicator
        asChild
        data-slot="checkbox-indicator"
        className={CHECKBOX_INDICATOR_CLASS}
      >
        <ListMark />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}
