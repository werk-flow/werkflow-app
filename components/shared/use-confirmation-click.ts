'use client';

import { useRef, type MouseEvent, type PointerEvent } from 'react';
import { DOUBLE_TAP_MS } from '@/lib/ui/double-tap';

/** Keep the gesture above both steps, even if a different button replaces the first.
 * WebKit reports each touch as a single click. Keyboard activation stays independent. */
export function useConfirmationClick({ replacesButton = false } = {}) {
  const tap = useRef({ last: -Infinity, repeat: false });
  return (requiresSeparateClick: boolean) => ({
    onPointerUp(event: PointerEvent<HTMLButtonElement>) {
      // A remounted button can reset the browser's mouse click count too.
      const track = replacesButton || event.pointerType === 'touch';
      tap.current.repeat = track && event.timeStamp - tap.current.last < DOUBLE_TAP_MS;
      tap.current.last = track ? event.timeStamp : -Infinity;
    },
    onClickCapture(event: MouseEvent<HTMLButtonElement>) {
      const repeat = event.detail > 1 || (event.detail === 1 && tap.current.repeat);
      tap.current.repeat = false;
      if (requiresSeparateClick && repeat) {
        // Stop both a native submit and an action's own click handler.
        event.preventDefault();
        event.stopPropagation();
      }
    },
  });
}

export type ConfirmationClick = ReturnType<typeof useConfirmationClick>;
