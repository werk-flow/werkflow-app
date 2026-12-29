'use client';

import { useRef, type MouseEvent, type PointerEvent } from 'react';
import { DOUBLE_TAP_MS } from '@/lib/ui/double-tap';

/** Keep the gesture above both steps, even if a different button replaces the first.
 * WebKit reports each touch as a single click. Keyboard activation stays independent. */
export function useConfirmationClick({ replacesButton = false } = {}) {
  const tap = useRef({ last: -Infinity, repeat: false });
  const press = useRef<{ pointerId: number; value: string | undefined } | null>(null);
  const releasedValue = useRef<string | undefined>(undefined);
  return (requiresSeparateClick: boolean, value?: string) => ({
    onPointerDown(event: PointerEvent<HTMLButtonElement>) {
      press.current = { pointerId: event.pointerId, value };
      releasedValue.current = undefined;
    },
    onPointerUp(event: PointerEvent<HTMLButtonElement>) {
      // A different pointer must neither confirm nor cancel the current press.
      releasedValue.current = undefined;
      if (value !== undefined && press.current?.pointerId !== event.pointerId) return;
      releasedValue.current = press.current?.value;
      press.current = null;
      // A remounted button can reset the browser's mouse click count too.
      const track = replacesButton || event.pointerType === 'touch' || event.pointerType === 'pen';
      tap.current.repeat = track && event.timeStamp - tap.current.last < DOUBLE_TAP_MS;
      tap.current.last = track ? event.timeStamp : -Infinity;
    },
    onClickCapture(event: Pick<MouseEvent, 'detail' | 'preventDefault' | 'stopPropagation'>) {
      const repeat = event.detail > 1 || (event.detail === 1 && tap.current.repeat);
      // A press begun before a refreshed preview arrived cannot confirm its new value.
      const stale = event.detail !== 0 && value !== undefined && releasedValue.current !== value;
      releasedValue.current = undefined;
      tap.current.repeat = false;
      if (requiresSeparateClick && (repeat || stale)) {
        // Stop both a native submit and an action's own click handler.
        event.preventDefault();
        event.stopPropagation();
      }
    },
  });
}

export type ConfirmationClick = ReturnType<typeof useConfirmationClick>;
