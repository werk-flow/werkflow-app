import type { ReactNode } from 'react';

import { SettingsCheckboxWithNote } from '@/components/settings/settings-checkbox-with-note';
import { InlinePending } from '@/components/ui/inline-pending';
import { AI_PRODUCT_NAME } from '@/lib/ai/name';
import { unconfirmedMarker } from '@/lib/ui/unconfirmed';

/** What the switch's note says in each position. */
const AI_SWITCH_NOTES = {
  on: `Alle Mitglieder können ${AI_PRODUCT_NAME} nutzen, sobald sie verfügbar ist.`,
  off: `${AI_PRODUCT_NAME} ist ausgeschaltet. Niemand in deiner Organisation kann sie nutzen.`,
} as const;
export const AI_SWITCH_NOTE_ID = 'ai-switch-note';

/**
 * The switch's line and its note, for the page and its loading screen. Its own
 * module: the switch's server action stays out of the settings loading screen.
 */
export function AiSwitchFrame({
  checkbox,
  enabled,
  busy = false,
  error,
}: {
  checkbox: ReactNode;
  /** Null while the value loads: the note keeps the place of the one it has when on. */
  enabled: boolean | null;
  busy?: boolean;
  error?: string | null;
}) {
  return (
    <div role="group" aria-label={AI_PRODUCT_NAME} {...unconfirmedMarker(busy)}>
      <SettingsCheckboxWithNote
        label={`${AI_PRODUCT_NAME} in dieser Organisation nutzen`}
        note={enabled === false ? AI_SWITCH_NOTES.off : AI_SWITCH_NOTES.on}
        noteId={AI_SWITCH_NOTE_ID}
        checkbox={checkbox}
        loading={enabled === null}
        pending={<InlinePending active={busy} label={`${AI_PRODUCT_NAME} wird umgeschaltet`} />}
        error={error}
      />
    </div>
  );
}
