'use client';

import * as React from 'react';

import { useFieldContext, useRemainingCharacters } from '@/components/ui/field';
import { FIELD_WORKER_TARGET_CLASS } from '@/components/ui/field-worker-targets';
import type { InputKind } from '@/lib/ui/forgiving-input';
import { cn } from '@/lib/utils';

type InputProps = React.ComponentProps<'input'> & {
  /**
   * A typed field: the right keyboard and autofill, and when it is left the
   * value is normalized („0171/123-45“ → „0171 123 45“) and a problem shows
   * in its `Field` (werkflow-design skill, "Forms forgive"): `PHONE_KIND`,
   * `IBAN_KIND`, `POSTAL_CODE_KIND` (lib/ui/forgiving-input.ts), `AMOUNT_KIND`
   * (lib/ui/amount-input.ts).
   */
  kind?: InputKind | undefined;
};

/** Writes a normalized value the way typing does, so `onChange` and form libraries see it. */
function replaceTypedValue(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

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
      onBlur,
      onChange,
      inputMode,
      autoComplete,
      autoCapitalize,
      spellCheck,
      ...props
    },
    ref,
  ) => {
    const field = useFieldContext();
    useRemainingCharacters(props.value, props.maxLength);
    const kindAttributes = kind?.attributes;
    return (
      <input
        type={type ?? kindAttributes?.type}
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
        inputMode={inputMode ?? kindAttributes?.inputMode}
        autoComplete={autoComplete ?? kindAttributes?.autoComplete}
        autoCapitalize={autoCapitalize ?? kindAttributes?.autoCapitalize}
        spellCheck={spellCheck ?? kindAttributes?.spellCheck}
        {...props}
        onChange={(event) => {
          onChange?.(event);
          // Once a problem shows, it leaves as soon as the value is right again.
          if (kind !== undefined && field?.controlError) {
            field.setControlError(kind.normalize(event.target.value).invalid ?? null);
          }
        }}
        onBlur={(event) => {
          if (kind !== undefined) {
            const normalized = kind.normalize(event.target.value);
            if (normalized.value !== event.target.value) replaceTypedValue(event.target, normalized.value);
            field?.setControlError(normalized.invalid ?? null);
          }
          onBlur?.(event);
        }}
      />
    );
  },
);
Input.displayName = 'Input';

export { Input, type InputProps };
