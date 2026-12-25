import type { ReactNode } from 'react';

import { SettingsCheckboxRow } from '@/components/settings/settings-checkbox-row';
import { SettingsNote } from '@/components/settings/settings-note';
import { ErrorText } from '@/components/ui/error-text';

/** A checkbox row with the sentence that says what it does, as close to it as a field's help to its field. */
export function SettingsCheckboxWithNote({
  label,
  note,
  noteId,
  checkbox,
  loading = false,
  pending,
  error,
}: {
  label: string;
  note: string;
  /** For the checkbox's `aria-describedby`. */
  noteId: string;
  checkbox: ReactNode;
  /** The note may read differently once the value is known. */
  loading?: boolean;
  /** The `InlinePending` of a checkbox that saves at once. */
  pending?: ReactNode;
  error?: string | null | undefined;
}) {
  return (
    <div>
      {/* The row's 44 px target reaches over the note's top, so 6 px stay between the words and the note. */}
      <div className="relative flex items-center gap-2">
        <SettingsCheckboxRow label={label} checkbox={checkbox} />
        {pending}
      </div>
      <div className="-mt-1.5 space-y-1.5">
        <SettingsNote id={noteId} text={note} loading={loading} />
        <ErrorText>{error}</ErrorText>
      </div>
    </div>
  );
}
