/** The controls the keyboard can reach unless they are hidden, inert or a pointer target only (`isKeyboardReachable`). */
export const KEYBOARD_CONTROL =
  'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])';

/** On the page and drawn: not hidden by itself, by CSS or by a container. */
export function isShown(element: HTMLElement): boolean {
  return element.checkVisibility({ visibilityProperty: true });
}

/** A control the keyboard can reach now: enabled, a tab stop, shown and outside an inert subtree. */
export function isKeyboardReachable(element: HTMLElement): boolean {
  return (
    element.matches(KEYBOARD_CONTROL) &&
    element.tabIndex >= 0 &&
    isShown(element) &&
    !element.closest('[inert]')
  );
}
