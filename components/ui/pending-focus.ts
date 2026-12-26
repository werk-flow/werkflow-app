'use client';

import { useEffect, useLayoutEffect, useRef, type FocusEventHandler, type MouseEventHandler } from 'react';

const PENDING_LAYER = '[role="dialog"][data-pending], [role="alertdialog"][data-pending]';

type Press = { button: HTMLElement; name: string | null };

const buttonName = (button: HTMLElement) => button.getAttribute('aria-label') ?? button.textContent;

/**
 * A layer's request disables the control that sent it, and the browser then drops the focus onto the page
 * body, or Radix's trap onto the layer's frame. A refused request leaves the layer open: a keyboard user
 * stood on the frame, which showed the focus ring, and the next Tab began at the first field again. So the
 * focus returns to that control when `pending` ends. A handler that focused another control, such as the
 * refused field, and a person who moved on meanwhile keep their place. The dialog behind an open
 * confirmation can catch the focus too; it is hidden from everyone then, so nobody moved there.
 *
 * When the pressed button has another name afterwards, the layer moved on: „Vorschau anzeigen“ became
 * „Jetzt buchen“, or a warning turned „Speichern“ into „Trotzdem speichern“. A second Enter would then
 * confirm what nobody has read, from the button and from a field of its form alike. The focus rests on the
 * frame instead, where Enter does nothing.
 *
 * Returns the handlers of the layer's content. They remember the focused control, because Chromium drops
 * the focus as soon as React disables the control, before any effect can look, and the pressed button with
 * its name, before the request swaps in „Wird gespeichert…“. Enter in a field clicks its form's button too.
 */
export function useFocusAfterPending(pending: boolean): {
  onFocus: FocusEventHandler<HTMLElement>;
  onClickCapture: MouseEventHandler<HTMLElement>;
} {
  const focused = useRef<HTMLElement | null>(null);
  const pressed = useRef<Press | null>(null);
  const held = useRef<{ control: HTMLElement; layer: HTMLElement; press: Press | null } | null>(null);
  useLayoutEffect(() => {
    if (!pending) return;
    const control = focused.current;
    const layer = control?.closest<HTMLElement>(PENDING_LAYER);
    held.current = control && layer && control !== layer ? { control, layer, press: pressed.current } : null;
    pressed.current = null;
  }, [pending]);
  // After the layout effects, so that a control focused there already keeps the focus.
  useEffect(() => {
    if (pending || !held.current) return;
    const { control, layer, press } = held.current;
    held.current = null;
    const active = document.activeElement;
    const lost =
      !active || active === document.body || active === layer || active.closest('[aria-hidden="true"]');
    if (!lost || layer.getAttribute('data-state') !== 'open') return;
    const target = press && buttonName(press.button) !== press.name ? layer : control;
    if (target.isConnected && !target.matches(':disabled')) target.focus({ preventScroll: true });
  }, [pending]);
  return {
    onFocus: (event) => {
      focused.current = event.target;
    },
    onClickCapture: ({ target }) => {
      const button = target instanceof Element && target.closest('button');
      if (button) pressed.current = { button, name: buttonName(button) };
    },
  };
}
