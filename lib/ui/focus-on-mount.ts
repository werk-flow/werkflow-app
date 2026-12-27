/**
 * Callback ref for an inline editor that the user's own click reveals (a
 * metadata field, a team name): focus follows that click into the field.
 * Never for a page or dialog that opens: a page keeps the browser's focus, a
 * dialog focuses its first control (jsx-a11y/no-autofocus).
 */
export function focusOnMount(element: HTMLElement | null): void {
  element?.focus();
}

/**
 * The same for a control that arrives after the click: it never takes the focus from where the user went meanwhile.
 * The second press of a double-click only moves the focus to what surrounds the control, so the control still takes it.
 */
export function focusLateArrival(element: HTMLElement | null): void {
  if (document.activeElement?.contains(element)) focusOnMount(element);
}
