/** A form's values, one entry per field. A field changes by replacement, never in place. */
export type FormFields = Readonly<Record<string, unknown>>;

/**
 * The draft after a step that started from `sent` landed: every field that
 * still holds its `sent` value takes its `next` value, and a field edited
 * since keeps the newer edit. The same draft object comes back when nothing
 * changes, so a caller's state update can bail out.
 */
export function keepNewerEdits<Fields extends FormFields>(
  current: Fields,
  sent: Fields,
  next: Fields,
): Fields {
  const result = { ...current };
  let changed = false;
  for (const key in next) {
    if (Object.is(current[key], sent[key]) && !Object.is(current[key], next[key])) {
      result[key] = next[key];
      changed = true;
    }
  }
  return changed ? result : current;
}

/** Whether any field of `draft` differs from its saved value. */
export function hasEdits<Fields extends FormFields>(draft: Fields, saved: Fields): boolean {
  for (const key in draft) if (!Object.is(draft[key], saved[key])) return true;
  return false;
}
