'use client';

import { useEffect, useRef } from 'react';

/**
 * A pressed submit is disabled while the save runs, which would drop the focus onto the dialog's frame.
 * The named control takes it: one that opens no phone keyboard. Enter keeps the field it was pressed in.
 */
export function keepFocusInForm(form: HTMLFormElement, controlId: string): void {
  if (document.activeElement !== form.querySelector('button[type="submit"]')) return;
  const control = form.elements.namedItem(controlId);
  if (control instanceof HTMLElement) control.focus();
}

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
