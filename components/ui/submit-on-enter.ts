import type * as React from 'react';

/** The form of a date or time field: the one its `data-form` names when it stands outside it, else the one around it. */
export function owningForm(field: HTMLElement): HTMLFormElement | null {
  const owner = field.dataset.form ? document.getElementById(field.dataset.form) : field.closest('form');
  return owner instanceof HTMLFormElement ? owner : null;
}

/**
 * Enter in a date or time field submits like in a native text field: through the form's button, and not
 * at all while that button is disabled or the key is held. A choice stays with the person: Enter picks
 * none of several submit buttons, and no button that sends its own `name`, such as the rule it assigns.
 * Without a form the key does nothing.
 */
export function submitOnEnter(e: React.KeyboardEvent<HTMLElement>): void {
  const form = owningForm(e.currentTarget);
  if (!form) return;
  e.preventDefault();
  if (e.repeat) return;
  const [button, otherChoice] = [...form.elements].filter(
    (element) => element instanceof HTMLButtonElement && element.type === 'submit',
  );
  if (!(button instanceof HTMLButtonElement) || otherChoice || button.name) return;
  if (!button.matches(':disabled')) form.requestSubmit(button);
}
