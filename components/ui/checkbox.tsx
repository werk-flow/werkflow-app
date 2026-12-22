'use client';

import * as React from 'react';
import { CheckIcon, Minus } from 'lucide-react';
import * as CheckboxPrimitive from '@radix-ui/react-checkbox';

import { cn } from '@/lib/utils';
import { FIELD_WORKER_TARGET_CLASS } from '@/components/ui/field-worker-targets';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';

function ListMark(props: React.ComponentProps<'span'> & { 'data-state'?: string }) {
  const Mark = props['data-state'] === 'indeterminate' ? Minus : CheckIcon;
  return (
    <span {...props}>
      <Mark className="size-3" />
    </span>
  );
}

function Checkbox({
  className,
  list,
  ...props
}: React.ComponentProps<typeof CheckboxPrimitive.Root> & { list?: boolean }) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        'peer relative size-4 shrink-0 rounded-xs border border-input bg-background transition-shadow outline-none focus-control disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive data-[state=checked]:border-control data-[state=checked]:bg-control data-[state=checked]:text-control-mark',
        !list && FIELD_WORKER_TARGET_CLASS,
        PRESS_FEEDBACK_CLASS,
        list ? 'list-check size-4.5' : 'field-checkbox-target',
        className,
      )}
      {...props}
    >
      {list && (
        <span
          aria-hidden="true"
          className="absolute left-1/2 top-1/2 size-11 -translate-x-1/2 -translate-y-1/2"
        />
      )}
      <CheckboxPrimitive.Indicator
        asChild={Boolean(list)}
        data-slot="checkbox-indicator"
        className="absolute inset-0 grid place-content-center text-current transition-none"
      >
        {list ? <ListMark /> : <CheckIcon className="size-3.5" />}
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

export { Checkbox };
