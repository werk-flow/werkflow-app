'use client';

import { useLayoutEffect, useRef, useState } from 'react';

import { focusFirstInvalidField } from '@/lib/ui/field-validation';

/**
 * What went wrong in a form that asks for a one-time code: a refused code marks its field and takes the
 * focus there, any other failure belongs to the form. One replaces the other. `fieldId` is the field's `htmlFor`,
 * `code` what the field holds. `refuseCode` speaks about the code of its own render, the one a submit sent: once
 * the field holds another code, the refusal says nothing about it and is dropped.
 */
export function useCodeFailure(
  fieldId: string,
  code: string,
): {
  codeError: string | null;
  formError: string | null;
  refuseCode: (message: string) => void;
  clearCodeError: () => void;
  setFormError: (message: string | null) => void;
} {
  const [failure, setFailure] = useState<{ onCode: boolean; message: string } | null>(null);
  const heldCode = useRef(code);
  useLayoutEffect(() => {
    heldCode.current = code;
  }, [code]);
  return {
    codeError: failure?.onCode ? failure.message : null,
    formError: failure && !failure.onCode ? failure.message : null,
    refuseCode(message) {
      if (heldCode.current !== code) return;
      setFailure({ onCode: true, message });
      focusFirstInvalidField({ [fieldId]: message });
    },
    clearCodeError: () => setFailure((current) => (current?.onCode ? null : current)),
    setFormError: (message) => setFailure(message === null ? null : { onCode: false, message }),
  };
}
