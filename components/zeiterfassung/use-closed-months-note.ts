import { useState } from 'react';

import type { ClosedMonths } from '@/lib/time-accounts/closed-months-missing-absences';
import { closedMonthsNote } from '@/components/zeiterfassung/closed-months-note';

/**
 * The end of a dialog that saved an absence change: it closes, or it stays on
 * the note about closed months until the person closes it, never raced by a
 * timer. `close` serves every way out and says whether a save landed.
 */
export function useClosedMonthsNote(reader: 'own' | 'office', onClose: (saved: boolean) => void) {
  const [note, setNote] = useState<string | null>(null);
  return {
    note,
    close: () => onClose(note !== null),
    finishSave: (closedMonths: ClosedMonths) => {
      const next = closedMonthsNote(closedMonths, reader);
      if (next) setNote(next);
      else onClose(true);
    },
  };
}
