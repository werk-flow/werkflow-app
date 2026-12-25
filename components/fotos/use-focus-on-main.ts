import { useEffect, useRef, type RefObject } from 'react';

/**
 * The button a keyboard pressed can vanish or lock while `step` changes: the focus then goes to the main one, and the
 * page stays put.
 */
export function useFocusOnMain(step: unknown): RefObject<HTMLButtonElement | null> {
  const main = useRef<HTMLButtonElement>(null);
  const shown = useRef(step);
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    const { activeElement, body } = document;
    if (!activeElement || activeElement === body || activeElement.matches(':disabled'))
      main.current?.focus({ preventScroll: true });
  }, [step]);
  return main;
}
