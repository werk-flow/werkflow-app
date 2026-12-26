'use client';

import * as React from 'react';
import { useFieldContext } from '@/components/ui/field';
import { owningForm } from '@/components/ui/submit-on-enter';
import { earlyDateError } from '@/lib/ui/date-segments';

/**
 * Refuses to submit the form of a date picker while its date lies before 1900: the field says so and
 * takes the focus. It listens on the form itself, before React's `onSubmit`, so every form with a date
 * refuses such a year without a check of its own.
 */
export function useRefusedEarlyYear(
  containerRef: React.RefObject<HTMLElement | null>,
  value: Date | undefined,
  disabled: boolean,
): void {
  const setControlError = useFieldContext()?.setControlError;
  const error = disabled ? null : earlyDateError(value);
  React.useEffect(() => {
    const form = containerRef.current && owningForm(containerRef.current);
    if (!error || !form) return;
    const refuse = (event: Event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      setControlError?.(error);
      containerRef.current?.focus();
    };
    form.addEventListener('submit', refuse, { capture: true });
    return () => {
      form.removeEventListener('submit', refuse, { capture: true });
      setControlError?.(null);
    };
  }, [containerRef, error, setControlError]);
}
