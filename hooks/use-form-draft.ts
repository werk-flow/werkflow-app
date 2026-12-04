'use client';

import { useState } from 'react';

import { hasEdits, keepNewerEdits, type FormFields } from '@/lib/ui/form-draft';

type DraftState<Fields extends FormFields> = { draft: Fields; saved: Fields };

/**
 * The values of a form whose fields stay editable while its save runs
 * (docs/technical/realtime-and-caching.md#add-a-mutation). The save's answer
 * never overwrites a field the user changed after pressing save:
 *
 * ```ts
 * const sent = form.draft;
 * const result = await save(sent);
 * if (result.success) form.saved(sent, emptyForm());
 * ```
 *
 * `saved(sent, next)` gives every field still at its sent value the value
 * `next` names (the cleared field of a create form; by default the sent value
 * itself) and makes `next` the saved state, so a field edited meanwhile keeps
 * the newer value and stays `edited`. `ui/save-answer-keeps-newer-edits`
 * refuses a form state that an answer replaces by hand.
 */
export function useFormDraft<Fields extends FormFields>(
  initial: () => Fields,
): {
  draft: Fields;
  /** Whether a field differs from the last saved or initial value. */
  edited: boolean;
  /** A user's change of one or more fields. */
  edit: (change: Partial<Fields> | ((draft: Fields) => Partial<Fields>)) => void;
  /** The save of `sent` was accepted; fields unchanged since take `next`. */
  saved: (sent: Fields, next?: Fields) => void;
} {
  const [state, setState] = useState<DraftState<Fields>>(() => {
    const draft = initial();
    return { draft, saved: draft };
  });
  return {
    draft: state.draft,
    edited: hasEdits(state.draft, state.saved),
    edit: (change) =>
      setState((current) => ({
        ...current,
        draft: { ...current.draft, ...(typeof change === 'function' ? change(current.draft) : change) },
      })),
    saved: (sent, next = sent) =>
      setState((current) => ({ draft: keepNewerEdits(current.draft, sent, next), saved: next })),
  };
}
