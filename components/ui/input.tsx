'use client';

import * as React from 'react';

import { useFieldContext } from '@/components/ui/field';
import { FIELD_WORKER_TARGET_CLASS } from '@/components/ui/field-worker-targets';
import { cn } from '@/lib/utils';

type InputProps = React.ComponentProps<'input'>;

// Inside a `Field`, the id, describedby, invalid and required attributes come
// from the field context unless the caller sets them; outside one nothing
// changes.
const Input = React.forwardRef<HTMLInputElement, InputProps>(
  (
    {
      className,
      type,
      id,
      'aria-describedby': ariaDescribedBy,
      'aria-invalid': ariaInvalid,
      'aria-required': ariaRequired,
      ...props
    },
    ref,
  ) => {
    const field = useFieldContext();
    return (
      <input
        type={type}
        data-slot="input"
        id={id ?? field?.controlId}
        aria-describedby={ariaDescribedBy ?? field?.describedBy}
        aria-invalid={ariaInvalid ?? (field?.invalid || undefined)}
        aria-required={ariaRequired ?? (field?.required || undefined)}
        className={cn(
          'file:text-foreground placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground dark:bg-input/30 border-input h-9 w-full min-w-0 rounded-md border bg-transparent px-3 py-1 text-base transition-[color,box-shadow] outline-none file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm',
          'focus-field',
          FIELD_WORKER_TARGET_CLASS,
          'aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive',
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Input.displayName = 'Input';

export { Input, type InputProps };
