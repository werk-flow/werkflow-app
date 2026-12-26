'use client';

import {
  useEffect,
  useLayoutEffect,
  useRef,
  type FocusEventHandler,
  type FormEventHandler,
  type KeyboardEventHandler,
  type MouseEventHandler,
  type PointerEventHandler,
} from 'react';

const PENDING_LAYER = '[role="dialog"][data-pending], [role="alertdialog"][data-pending]';

/** The pressed button, what it did then, and the control the press came from: the button or a field. */
type Press = { button: HTMLButtonElement; action: string; from: Element | null };

/** A running request: `kept` is the field it was sent from, when that field stayed enabled and focused. */
type Held = { control: HTMLElement; layer: HTMLElement; press: Press | null; kept: Element | null };

/** What a press on the button does: its name, and in `value` the content it confirms. */
const actionOf = (button: HTMLButtonElement) =>
  JSON.stringify([button.getAttribute('aria-label') ?? button.textContent, button.value]);

const pressOf = (button: HTMLButtonElement): Press => ({
  button,
  action: actionOf(button),
  from: document.activeElement,
});

/**
 * A layer's request disables the control that sent it, and the browser then drops the focus onto the page
 * body, or Radix's trap onto the layer's frame. A refused request leaves the layer open: a keyboard user
 * stood on the frame, which showed the focus ring, and the next Tab began at the first field again. So the
 * focus returns to that control when `pending` ends. A handler that focused another control, such as the
 * refused field, and a person who moved on meanwhile keep their place. The dialog behind an open
 * confirmation can catch the focus too; it is hidden from everyone then, so nobody moved there.
 *
 * When the pressed button does something else afterwards, the layer moved on: „Vorschau anzeigen“ became
 * „Jetzt buchen“, or a warning turned „Speichern“ into „Trotzdem speichern“. A second Enter would then
 * confirm what nobody has read, from the button and from a field of its form alike, also from a field that
 * stayed enabled and kept the focus all along. The focus rests on the frame instead, where Enter does nothing.
 *
 * The button's `value` carries what it confirms. Set it wherever a request can replace that content under
 * the same name, such as „Übernehmen“ under a price preview: only then does the change show here.
 *
 * Returns the handlers of the layer's content. They remember the focused control, because Chromium drops
 * the focus as soon as React disables the control, before any effect can look, and the pressed button with
 * its action, before the request swaps in „Wird gespeichert…“. Enter in a native field clicks its form's
 * button; in a date or time field it only submits (`submitOnEnter`). The next key or pointer press forgets
 * the last one, because a press that a field error refused starts no request. A held key is no new press.
 */
export function useFocusAfterPending(pending: boolean): {
  onFocus: FocusEventHandler<HTMLElement>;
  onClickCapture: MouseEventHandler<HTMLElement>;
  onSubmitCapture: FormEventHandler<HTMLElement>;
  onKeyDownCapture: KeyboardEventHandler<HTMLElement>;
  onPointerDownCapture: PointerEventHandler<HTMLElement>;
} {
  const focused = useRef<HTMLElement | null>(null);
  const pressed = useRef<Press | null>(null);
  const held = useRef<Held | null>(null);
  useLayoutEffect(() => {
    if (!pending) return;
    const control = focused.current;
    const layer = control?.closest<HTMLElement>(PENDING_LAYER);
    const press = pressed.current;
    pressed.current = null;
    const from = press?.from;
    const kept = from && from === document.activeElement && !from.matches(':disabled') ? from : null;
    held.current = control && layer && control !== layer ? { control, layer, press, kept } : null;
  }, [pending]);
  // After the layout effects, so that a control focused there already keeps the focus.
  useEffect(() => {
    if (pending || !held.current) return;
    const { control, layer, press, kept } = held.current;
    held.current = null;
    const active = document.activeElement;
    const lost =
      !active || active === document.body || active === layer || active.closest('[aria-hidden="true"]');
    const changed = press !== null && actionOf(press.button) !== press.action;
    if (layer.getAttribute('data-state') !== 'open' || !(lost || (changed && active === kept))) return;
    const target = changed ? layer : control;
    if (target.isConnected && !target.matches(':disabled')) target.focus({ preventScroll: true });
  }, [pending]);
  return {
    onFocus: (event) => {
      focused.current = event.target;
    },
    onClickCapture: ({ target }) => {
      const button = target instanceof Element && target.closest('button');
      if (button) pressed.current = pressOf(button);
    },
    onSubmitCapture: ({ nativeEvent }) => {
      const button = nativeEvent instanceof SubmitEvent && nativeEvent.submitter;
      if (button instanceof HTMLButtonElement) pressed.current = pressOf(button);
    },
    onKeyDownCapture: ({ repeat }) => {
      if (!repeat) pressed.current = null;
    },
    onPointerDownCapture: () => {
      pressed.current = null;
    },
  };
}
