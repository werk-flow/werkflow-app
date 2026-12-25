/**
 * A submit that disables itself while saving would drop its focus onto the dialog frame. Rest the focus on
 * the named field instead, one that opens no phone keyboard. Enter submits from a field, and that field keeps its
 * focus.
 */
export function keepFocusOffSubmit(form: HTMLFormElement, fieldId: string): void {
  if (document.activeElement !== form.querySelector('button[type="submit"]')) return;
  const control = form.elements.namedItem(fieldId);
  if (control instanceof HTMLElement) control.focus();
}
