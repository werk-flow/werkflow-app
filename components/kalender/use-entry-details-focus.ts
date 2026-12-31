import { useLayoutEffect, useRef } from 'react';

import type { EntryDetailsDraft } from './use-entry-details-draft';

/** The controls that take the focus when the pressed one leaves the dialog. */
export const ENTRY_DETAILS_FOCUS = {
  edit: 'entry-details-edit',
  date: 'entry-details-date',
  addBreak: 'entry-details-add-break',
} as const;

/**
 * „Bearbeiten“, „Abbrechen“, „Pause hinzufügen“ and „Entfernen“ replace themselves. Without a next
 * control the focus would fall onto the dialog's frame, and a keyboard user would start over.
 */
export function useEntryDetailsFocus({
  isEditing,
  editedBreaks,
}: Pick<EntryDetailsDraft, 'isEditing' | 'editedBreaks'>): void {
  const breakCount = editedBreaks.length;
  const shown = useRef({ isEditing, breakCount });
  useLayoutEffect(() => {
    const before = shown.current;
    shown.current = { isEditing, breakCount };
    const active = document.activeElement;
    // A refresh of the recorded block changes the same values: whoever still stands somewhere stays there.
    if (active && active !== document.body) return;
    const ids =
      before.isEditing !== isEditing
        ? isEditing
          ? [ENTRY_DETAILS_FOCUS.date]
          : [ENTRY_DETAILS_FOCUS.edit]
        : before.breakCount !== breakCount && isEditing
          ? [ENTRY_DETAILS_FOCUS.addBreak, ENTRY_DETAILS_FOCUS.date]
          : [];
    for (const id of ids) {
      const control = document.getElementById(id);
      if (!control) continue;
      control.focus();
      return;
    }
  }, [isEditing, breakCount]);
}
