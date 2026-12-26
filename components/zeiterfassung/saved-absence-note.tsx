import { useId } from 'react';

/**
 * What a saved absence leaves to read, such as closed months that do not count
 * it. It stays until the person closes the dialog or card around it, and a
 * screen reader hears it.
 */
export function SavedAbsenceNote({ children }: { children: string }) {
  return (
    <p id={useId()} data-saved-absence-note="" role="status" className="text-xs text-muted-foreground">
      {children}
    </p>
  );
}
