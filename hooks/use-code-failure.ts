'use client';

import { useState } from 'react';

import { focusFirstInvalidField } from '@/lib/ui/field-validation';

/**
 * What went wrong in a form that asks for a one-time code: a refused code marks its field and takes the
 * focus there, any other failure belongs to the form. One replaces the other. `fieldId` is the field's `htmlFor`.
 */
export function useCodeFailure(fieldId: string): {
  codeError: string | null;
  formError: string | null;
  refuseCode: (message: string) => void;
  clearCodeError: () => void;
  setFormError: (message: string | null) => void;
} {
  const [failure, setFailure] = useState<{ onCode: boolean; message: string } | null>(null);
  return {
    codeError: failure?.onCode ? failure.message : null,
    formError: failure && !failure.onCode ? failure.message : null,
    refuseCode(message) {
      setFailure({ onCode: true, message });
      focusFirstInvalidField({ [fieldId]: message });
    },
    clearCodeError: () => setFailure((current) => (current?.onCode ? null : current)),
    setFormError: (message) => setFailure(message === null ? null : { onCode: false, message }),
  };
}
