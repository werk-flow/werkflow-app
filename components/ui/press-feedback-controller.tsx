'use client';

import { useLayoutEffect } from 'react';

function pressedAction(event: PointerEvent): Element | null {
  if (event.button !== 0 || !event.isPrimary || !(event.target instanceof Element)) return null;
  if (
    event.target.closest(
      'textarea, [contenteditable="true"], input:not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]):not([type="range"])',
    )
  )
    return null;
  const action = event.target.closest(
    'button, a[href], summary, input[type="button"], input[type="submit"], input[type="reset"], input[type="checkbox"], input[type="radio"], input[type="range"], [role="button"], [role="tab"], [role="checkbox"], [role="switch"], [role="radio"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="option"], [role="slider"], [data-press-feedback]',
  );
  return action?.closest(':disabled, [aria-disabled="true"], [inert]') ? null : action;
}

/** Native touch :active can arrive after the first frame; one controller covers portals too. */
export function PressFeedback() {
  useLayoutEffect(() => {
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    let pressed: { pointerId: number; target: Element } | null = null;
    const clear = () => {
      pressed?.target.removeAttribute('data-pressed');
      pressed = null;
    };
    const begin = (event: PointerEvent) => {
      clear();
      const target = pressedAction(event);
      if (!target) return;
      pressed = { pointerId: event.pointerId, target };
      target.setAttribute('data-pressed', 'true');
    };
    const end = (event: PointerEvent) => {
      if (event.pointerId === pressed?.pointerId) clear();
    };
    const leave = (event: PointerEvent) => {
      if (
        event.pointerId === pressed?.pointerId &&
        !pressed.target.contains(event.relatedTarget instanceof Node ? event.relatedTarget : null)
      )
        clear();
    };
    document.addEventListener('pointerdown', begin, options);
    document.addEventListener('pointerup', end, options);
    document.addEventListener('pointercancel', end, options);
    document.addEventListener('pointerout', leave, options);
    window.addEventListener('blur', clear, options);
    return () => {
      clear();
      controller.abort();
    };
  }, []);
  return null;
}
