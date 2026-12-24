/**
 * Submit-time validation (design canon, "Forms and Enter"): the submit button
 * stays enabled, and a submit with missing input marks the fields through
 * `Field`'s `error` and moves focus to the first one. `errors` is keyed by
 * control id (`Field htmlFor`) in visual order; an `undefined` entry is a
 * valid field. Returns true when the form must not submit.
 */
export function focusFirstInvalidField(errors: Readonly<Record<string, string | undefined>>): boolean {
  const firstInvalidId = Object.entries(errors).find(([, message]) => message)?.[0];
  if (!firstInvalidId) return false;
  const control = document.getElementById(firstInvalidId);
  control?.focus();
  // The error renders under the control after this call; a control already in view would leave it hidden.
  requestAnimationFrame(() => {
    const field = control?.closest<HTMLElement>('[data-slot="field"]');
    if (!field) return;
    // 16 px clear of a docked footer or header.
    field.style.scrollMarginBlock = '1rem';
    field.scrollIntoView({ block: 'nearest' });
  });
  return true;
}

/**
 * A submit that disables itself while saving would drop its focus onto the dialog frame. Rest the focus on
 * the named field instead. Enter submits from a field, and that field keeps its focus.
 */
export function keepFocusOffSubmit(form: HTMLFormElement, fieldId: string): void {
  if (document.activeElement !== form.querySelector('button[type="submit"]')) return;
  const control = form.elements.namedItem(fieldId);
  if (control instanceof HTMLElement) control.focus();
}

export const REASON_MIN_3_MESSAGE = 'Bitte gib eine Begründung mit mindestens 3 Zeichen an.';
