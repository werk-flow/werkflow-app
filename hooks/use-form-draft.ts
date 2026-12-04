'use client';

import { useState } from 'react';

import { hasEdits, keepNewerEdits, type FormFields } from '@/lib/ui/form-draft';

type DraftState<Fields extends FormFields> = { draft: Fields; saved: Fields };

/**
 * The values of a form whose fields stay editable while its save runs
 * (werkflow-design skill, "Add a form or a dialog"). The save's answer never
 * overwrites what the user changed after pressing save:
 *
 * ```ts
 * const sent = form.draft;
 * const result = await save(sent);
 * if (result.success) form.saved(sent, emptyForm());
 * ```
 *
 * `saved(sent, next)` makes `next` the saved state, and the draft too while it
 * is still the one sent (the cleared form of a create form, or the value the
 * server stored). A draft edited meanwhile keeps all its values. `adopt(next)`
 * takes a newer read, such as another session's save, even while a save runs:
 * a draft untouched since the last save or read shows it, an edited one keeps
 * its values on top of it.
 * `ui/save-answer-keeps-newer-edits` refuses a form state that an answer
 * replaces by hand.
 */
export function useFormDraft<Fields extends FormFields>(
  initial: () => Fields,
): {
  draft: Fields;
  /** Whether a field differs from the last saved, adopted or initial value. */
  edited: boolean;
  /** A user's change of one or more fields. */
  edit: (change: Partial<Fields>) => void;
  /** The save of `sent` was accepted as `next`. */
  saved: (sent: Fields, next: Fields) => void;
  /** A newer read of the saved values. */
  adopt: (next: Fields) => void;
} {
  const [state, setState] = useState<DraftState<Fields>>(() => {
    const draft = initial();
    return { draft, saved: draft };
  });
  return {
    draft: state.draft,
    edited: hasEdits(state.draft, state.saved),
    edit: (change) => setState((current) => ({ ...current, draft: { ...current.draft, ...change } })),
    saved: (sent, next) =>
      setState((current) => ({ draft: keepNewerEdits(current.draft, sent, next), saved: next })),
    adopt: (next) =>
      setState((current) => ({ draft: keepNewerEdits(current.draft, current.saved, next), saved: next })),
  };
}
