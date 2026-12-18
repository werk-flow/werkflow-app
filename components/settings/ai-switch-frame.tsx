import type { ReactNode } from 'react';
import { AI_PRODUCT_NAME } from '@/lib/ai/name';

/** What the switch's note says in each position. */
export const AI_SWITCH_NOTES = {
  on: `Alle Mitglieder können ${AI_PRODUCT_NAME} nutzen, sobald sie verfügbar ist.`,
  off: `${AI_PRODUCT_NAME} ist ausgeschaltet. Niemand in deiner Organisation kann sie nutzen.`,
} as const;

/**
 * The switch's line and its note, for the card and its loading screen. Its own
 * module: the card's server action stays out of the settings loading screen.
 */
export function AiSwitchFrame({
  checkbox,
  pending,
  note,
}: {
  checkbox: ReactNode;
  pending?: ReactNode;
  note: ReactNode;
}) {
  return (
    <>
      <div className="flex items-center gap-2">
        <label className="flex items-center gap-2 text-sm font-medium text-foreground">
          {checkbox}
          {AI_PRODUCT_NAME} in dieser Organisation nutzen
        </label>
        {pending}
      </div>
      {note}
    </>
  );
}
