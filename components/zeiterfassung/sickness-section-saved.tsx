import { useId } from 'react';

import { SavedAbsenceNote } from '@/components/zeiterfassung/saved-absence-note';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import { focusOnMount } from '@/lib/ui/focus-on-mount';

/**
 * An own sickness dialog after the save, open on what the person should read
 * until they acknowledge it. The button takes the focus the submit had, and a
 * screen reader reads the notes with it.
 */
export function OwnSicknessSaved({
  notes,
  onAcknowledge,
}: {
  notes: readonly string[];
  onAcknowledge: () => void;
}) {
  const notesId = useId();
  return (
    <>
      <div id={notesId} className="grid gap-4 py-4">
        {notes.map((note) => (
          <SavedAbsenceNote key={note}>{note}</SavedAbsenceNote>
        ))}
      </div>
      <DialogFooter>
        <Button type="button" ref={focusOnMount} aria-describedby={notesId} onClick={onAcknowledge}>
          Verstanden
        </Button>
      </DialogFooter>
    </>
  );
}
