import { createContext, useContext, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { FieldHandle } from '@/components/ui/form-scroll';

/** A touch or tab change can cancel a request before the choices arrive. */
export const PendingField = createContext<RefObject<symbol | null> | null>(null);

/** Attach to the marked controls. Their refs arrive in display order, after the errors are drawn. */
export function useMarkedFields() {
  const local = useRef<symbol | null>(null);
  const pending = useContext(PendingField) ?? local;
  const [attempt, setAttempt] = useState<symbol>();
  const first = useRef<FieldHandle>(null);
  useLayoutEffect(() => {
    if (pending.current === attempt && first.current) {
      pending.current = null;
      first.current.focus();
    }
    first.current = null;
  });
  return {
    requestFocus: () => {
      pending.current = Symbol();
      setAttempt(pending.current);
    },
    cancelFocus: () => {
      pending.current = null;
    },
    marked: (control: FieldHandle | null) => {
      if (pending.current === attempt) first.current ??= control;
    },
  };
}
