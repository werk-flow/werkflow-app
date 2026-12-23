'use client';

import * as React from 'react';

import { formControlClass, useFieldContext, useRemainingCharacters } from '@/components/ui/field';
import { cn } from '@/lib/utils';

// Inside a `Field`, the id, describedby, invalid and required attributes come
// from the field context unless the caller sets them. `rows` is deliberately
// not part of the canon: the textarea sizes to its content (`field-sizing`).
const Textarea = React.forwardRef<HTMLTextAreaElement, React.ComponentProps<'textarea'>>(
  (
    {
      className,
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
      <textarea
        ref={ref}
        data-slot="textarea"
        id={id ?? field?.controlId}
        aria-describedby={ariaDescribedBy ?? field?.describedBy}
        aria-invalid={ariaInvalid ?? (field?.invalid || undefined)}
        aria-required={ariaRequired ?? (field?.required || undefined)}
        className={cn(
          'flex field-sizing-content min-h-16 w-full rounded-md border border-input bg-background px-3 py-2 text-base transition-[color,box-shadow] outline-none placeholder:text-muted-foreground focus-field disabled:cursor-not-allowed aria-invalid:border-destructive md:text-sm',
          field?.form
            ? [
                formControlClass(props.disabled, ariaInvalid ?? field.invalid),
                'min-h-22 resize-none leading-snug md:min-h-18.5',
              ]
            : 'disabled:opacity-50',
          className,
        )}
        {...props}
      />
    );
  },
);

Textarea.displayName = 'Textarea';

export { Textarea };
