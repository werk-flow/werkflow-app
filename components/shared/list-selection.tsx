'use client';

import { cn } from '@/lib/utils';
import {
  createContext,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefCallback,
} from 'react';

/** A list's selection replaces only its phone action. Desktop keeps the action in the header. */
export const SelectionBarRef = createContext<RefCallback<HTMLDivElement> | null>(null);

export function ListWithPhoneAction({
  children,
  action,
  docked,
}: {
  children: ReactNode;
  action: ReactNode;
  docked: boolean;
}) {
  const [selecting, setSelecting] = useState(false);
  const primary = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef(false);
  const register = useCallback((bar: HTMLDivElement | null) => {
    if (!bar) return;
    if (primary.current?.contains(document.activeElement)) {
      const clear = bar.querySelector<HTMLButtonElement>('[data-pattern-region="clear"]');
      clear?.focus({ preventScroll: true });
    }
    setSelecting(true);
    return () => {
      restoreFocus.current = bar.contains(document.activeElement);
      setSelecting(false);
    };
  }, []);

  useLayoutEffect(() => {
    if (!selecting && restoreFocus.current) {
      restoreFocus.current = false;
      const create = primary.current?.querySelector('button');
      create?.focus({ preventScroll: true });
    }
  }, [selecting]);

  return (
    <SelectionBarRef.Provider value={register}>
      {children}
      {!selecting && (
        <div
          ref={primary}
          data-pattern-region="primary"
          className={cn('shrink-0 px-4 empty:hidden md:hidden', docked ? 'border-t py-2.5 pb-3' : 'py-3')}
        >
          {action}
        </div>
      )}
    </SelectionBarRef.Provider>
  );
}
