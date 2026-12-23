'use client';

import * as React from 'react';

import { formControlClass, useFieldContext, useRemainingCharacters } from '@/components/ui/field';
import { FIELD_WORKER_TARGET_CLASS } from '@/components/ui/field-worker-targets';
import type { InputKind } from '@/lib/ui/input-kind';
import { cn } from '@/lib/utils';

type InputProps = React.ComponentProps<'input'> & {
  /**
   * A typed field (lib/ui/input-kind.ts): `PHONE_KIND`, `IBAN_KIND`,
   * `POSTAL_CODE_KIND` (lib/ui/forgiving-input.ts), `AMOUNT_KIND`
   * (lib/ui/amount-input.ts).
   */
  kind?: InputKind | undefined;
};

// Inside a `Field`, the id, describedby, invalid and required attributes come
// from the field context unless the caller sets them; outside one nothing
// changes.
const Input = React.forwardRef<HTMLInputElement, InputProps>(
  (
    {
      className,
      type,
      kind,
      id,
      'aria-describedby': ariaDescribedBy,
      'aria-invalid': ariaInvalid,
      'aria-required': ariaRequired,
      ...props
    },
    ref,
  ) => {
    const field = useFieldContext();
    useRemainingCharacters(props.value, props.maxLength);
    return (
      <input
        type={type}
        data-slot="input"
        id={id ?? field?.controlId}
        aria-describedby={ariaDescribedBy ?? field?.describedBy}
        aria-invalid={ariaInvalid ?? (field?.invalid || undefined)}
        aria-required={ariaRequired ?? (field?.required || undefined)}
        className={cn(
          'placeholder:text-muted-foreground border-input h-9 w-full min-w-0 rounded-md border bg-background px-3 py-1 text-base transition-[color,box-shadow] outline-none disabled:pointer-events-none disabled:cursor-not-allowed md:text-sm',
          'focus-field',
          FIELD_WORKER_TARGET_CLASS,
          'aria-invalid:border-destructive',
          field?.form
            ? [formControlClass(props.disabled, ariaInvalid ?? field.invalid), 'h-11 md:h-9']
            : 'disabled:opacity-50',
          className,
        )}
        ref={ref}
        {...props}
        {...kind?.bind({ ...props, type }, field)}
      />
    );
  },
);
Input.displayName = 'Input';

export { Input, type InputProps };
