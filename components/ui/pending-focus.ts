'use client';

import { useEffect, useLayoutEffect, useRef, type FocusEvent } from 'react';

const PENDING_LAYER = '[role="dialog"][data-pending], [role="alertdialog"][data-pending]';

/**
 * A layer's request disables the control that sent it, and the browser then drops the focus onto the page
 * body, or Radix's trap onto the layer's frame. A refused request leaves the layer open: a keyboard user
 * stood on the frame, which showed the focus ring, and the next Tab began at the first field again. So the
 * focus returns to that control when `pending` ends. A handler that focused another control, such as the
 * refused field, and a person who moved on meanwhile keep their place. The dialog behind an open
 * confirmation can catch the focus too; it is hidden from everyone then, so nobody moved there.
 *
 * Returns the `onFocus` of the layer's content. It remembers the focused control, because Chromium drops
 * the focus as soon as React disables the control, before any effect can look.
 */
export function useFocusAfterPending(pending: boolean): (event: FocusEvent<HTMLElement>) => void {
  const focused = useRef<HTMLElement | null>(null);
  const held = useRef<{ control: HTMLElement; layer: Element } | null>(null);
  useLayoutEffect(() => {
    if (!pending) return;
    const control = focused.current;
    const layer = control?.closest(PENDING_LAYER);
    held.current = control && layer && control !== layer ? { control, layer } : null;
  }, [pending]);
  // After the layout effects, so that a control focused there already keeps the focus.
  useEffect(() => {
    if (pending || !held.current) return;
    const { control, layer } = held.current;
    held.current = null;
    const active = document.activeElement;
    const lost =
      !active || active === document.body || active === layer || active.closest('[aria-hidden="true"]');
    if (!lost || layer.getAttribute('data-state') !== 'open') return;
    if (control.isConnected && !control.matches(':disabled')) control.focus({ preventScroll: true });
  }, [pending]);
  return (event) => {
    focused.current = event.target;
  };
}
