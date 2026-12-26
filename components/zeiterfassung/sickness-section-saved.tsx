import { SavedSicknessSummary } from '@/components/mitarbeiter/sickness-report-saved';
import { SavedAbsenceNote } from '@/components/zeiterfassung/saved-absence-note';

/** An own sickness dialog after the save: what the person should read, until they acknowledge it. */
export function ownSicknessSaved(notes: readonly string[], onAcknowledge: () => void) {
  return {
    content: (
      <SavedSicknessSummary>
        {notes.map((note) => (
          <SavedAbsenceNote key={note}>{note}</SavedAbsenceNote>
        ))}
      </SavedSicknessSummary>
    ),
    action: { label: 'Verstanden', onClick: onAcknowledge },
  };
}
