'use client';

import { useEffect, useRef } from 'react';

/**
 * „Erneut versuchen“ turns disabled while its region reads again and leaves with the failure, which drops
 * the focus onto the dialog's frame. When the read settles, focus goes to what stands there now. A control
 * the user moved to meanwhile keeps it.
 */
export function useFocusAfterRetry(reading: boolean, target: () => HTMLElement | null): void {
  const targetRef = useRef(target);
  useEffect(() => {
    targetRef.current = target;
  });
  useEffect(() => {
    if (reading) return;
    const active = document.activeElement;
    if (active === document.body || active?.matches('[data-slot="dialog-content"]'))
      targetRef.current()?.focus();
  }, [reading]);
}
