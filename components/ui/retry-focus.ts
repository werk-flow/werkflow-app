'use client';

import { useCallback, useEffect, useRef, type RefCallback } from 'react';

/** A layer keeps the focus inside itself (`useFocusAfterPending`, Radix's focus trap). */
const LAYER = '[role="dialog"], [role="alertdialog"], [role="listbox"], [role="menu"]';

type Place = { parent: Element; index: number };

/** Where the notice and each element around it stand, nearest first. */
function placesOf(notice: Element): Place[] {
  const places: Place[] = [];
  for (let node = notice; node.parentElement; node = node.parentElement)
    places.push({ parent: node.parentElement, index: [...node.parentElement.children].indexOf(node) });
  return places;
}

function focusLoaded(places: Place[]): void {
  const place = places.find(({ parent }) => parent.isConnected);
  const loaded = place?.parent.children[place.index] ?? place?.parent;
  if (!(loaded instanceof HTMLElement)) return;
  if (!loaded.hasAttribute('tabindex') && loaded.tabIndex < 0) {
    loaded.tabIndex = -1;
    loaded.addEventListener('blur', () => loaded.removeAttribute('tabindex'), { once: true });
  }
  loaded.focus({ preventScroll: true });
}

/**
 * A retry disables its button, and a success removes it: either way the browser drops the focus onto the
 * page body, and the next Tab starts at the top of the page. So the focus moves to what loaded in the
 * notice's place, and returns to the button when the retry failed. It moves without scrolling, and never
 * away from a control that a person or a form focused meanwhile.
 *
 * Put `ref` on the notice that holds the button, and call `onRetry` on its press.
 */
export function useRetryFocus(pending: boolean): { ref: RefCallback<HTMLElement>; onRetry: () => void } {
  const notice = useRef<HTMLElement | null>(null);
  const pressed = useRef(false);
  const ref = useCallback((node: HTMLElement | null) => {
    if (!node) return;
    notice.current = node;
    return () => {
      notice.current = null;
      const active = document.activeElement;
      const held = node.contains(active) || (pressed.current && active === document.body);
      if (!held || node.closest(LAYER)) return;
      const places = placesOf(node);
      // React has committed what loaded, and a form's own focus, by then.
      queueMicrotask(() => {
        if (!node.isConnected && document.activeElement === document.body) focusLoaded(places);
      });
    };
  }, []);
  useEffect(() => {
    if (pending || !pressed.current) return;
    pressed.current = false;
    if (document.activeElement === document.body)
      notice.current?.querySelector('button')?.focus({ preventScroll: true });
  }, [pending]);
  return {
    ref,
    onRetry: () => {
      pressed.current = true;
    },
  };
}
