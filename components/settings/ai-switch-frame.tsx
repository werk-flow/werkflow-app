import type { ReactNode } from 'react';

import { SettingsCheckboxRow } from '@/components/settings/settings-checkbox-row';
import { SettingsNote } from '@/components/settings/settings-note';
import { ErrorText } from '@/components/ui/error-text';
import { InlinePending } from '@/components/ui/inline-pending';
import { AI_PRODUCT_NAME } from '@/lib/ai/name';
import { unconfirmedMarker } from '@/lib/ui/unconfirmed';

/** What the switch's note says in each position. */
const AI_SWITCH_NOTES = {
  on: `Alle Mitglieder können ${AI_PRODUCT_NAME} nutzen, sobald sie verfügbar ist.`,
  off: `${AI_PRODUCT_NAME} ist ausgeschaltet. Niemand in deiner Organisation kann sie nutzen.`,
} as const;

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
    <div role="group" aria-label={AI_PRODUCT_NAME} className="space-y-1" {...unconfirmedMarker(busy)}>
      <div className="flex items-center gap-2">
        <SettingsCheckboxRow label={`${AI_PRODUCT_NAME} in dieser Organisation nutzen`} checkbox={checkbox} />
        <InlinePending active={busy} label={`${AI_PRODUCT_NAME} wird umgeschaltet`} />
      </div>
      <SettingsNote
        text={enabled === false ? AI_SWITCH_NOTES.off : AI_SWITCH_NOTES.on}
        loading={enabled === null}
      />
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
