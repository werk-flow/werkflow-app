'use client';
import { useState } from 'react';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

/** Both period decisions keep the typed reason when the server refuses. */
export function usePeriodReason(id: string, initial: string, requiredMessage: string) {
  const [reason, setReason] = useState(initial);
  const [reasonError, setReasonError] = useState<string>();
  const [error, setError] = useState<string | null>(null);
  function validate() {
    setError(null);
    const missing = reason.trim() ? undefined : requiredMessage;
    setReasonError(missing);
    return !focusFirstInvalidField({ [id]: missing });
  }
  const field = (
    <Field density="form" label="Begründung" htmlFor={id} required error={reasonError}>
      <Input
        id={id}
        value={reason}
        onChange={(event) => {
          setReason(event.target.value);
          setReasonError(undefined);
          setError(null);
        }}
      />
    </Field>
  );
  return { field, reason, error, setError, validate };
}
