// What only the calendar's and the dispatch's forms need beside `focusFirstInvalidField`. A file of its own,
// because field-validation.ts ships with every form, also with the page a job prefetches.

/** The error map of a check that lists its missing inputs in visual order. */
export function errorsByControlId(
  inputs: readonly { elementId: string; message: string }[],
): Record<string, string> {
  return Object.fromEntries(inputs.map(({ elementId, message }) => [elementId, message]));
}

export const REASON_MIN_8_MESSAGE = 'Bitte gib eine Begründung mit mindestens 8 Zeichen an.';
