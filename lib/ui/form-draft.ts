/** A form's values, one entry per field. A field changes by replacement, never in place. */
export type FormFields = Readonly<Record<string, unknown>>;

/** Whether any field of `draft` differs from its value in `other`. */
export function hasEdits<Fields extends FormFields>(draft: Fields, other: Fields): boolean {
  for (const key in draft) if (!Object.is(draft[key], other[key])) return true;
  return false;
}

/**
 * The draft after a step that started from `sent` landed: `next` while the
 * draft is still the one that was sent, else the draft as it is. Every edit
 * makes a new draft, so an edit typed back to the sent value still counts. A
 * draft's fields describe one record, so an answer never mixes them: a kept
 * amount beside a price quantity reset to its default would state another price.
 */
export function keepNewerEdits<Fields extends FormFields>(
  current: Fields,
  sent: Fields,
  next: Fields,
): Fields {
  return current === sent ? next : current;
}
