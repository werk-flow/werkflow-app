'use client';
import { useState } from 'react';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useFormDraft } from '@/hooks/use-form-draft';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

/** Both period decisions keep the typed reason when the server refuses. */
export function usePeriodReason(id: string, initial: string, requiredMessage: string) {
  const form = useFormDraft(() => ({ reason: initial }));
  const { reason } = form.draft;
  const [reasonError, setReasonError] = useState<string>();
  const [error, setError] = useState<string | null>(null);
  const missing = reason.trim() ? undefined : requiredMessage;
  function validate() {
    setError(null);
    setReasonError(missing);
    return !focusFirstInvalidField({ [id]: missing });
  }
  const field = (
    <Field density="form" label="Begründung" htmlFor={id} required error={reasonError}>
      <Input
        id={id}
        value={reason}
        onChange={(event) => {
          form.edit({ reason: event.target.value });
          setReasonError(undefined);
          setError(null);
        }}
        onBlur={() => setReasonError(missing)}
      />
    </Field>
  );
  return { field, reason, error, setError, validate };
}
