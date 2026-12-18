'use client';

import { useShownServerNavEntry } from '@/components/sidebar/server-nav-entry';
import { AI_PRODUCT_NAME } from '@/lib/ai/name';

/** What a WerkFlow KI page says in an organization WerkFlow has not released it to. */
export function KiNotReleased() {
  return (
    <p className="text-sm text-muted-foreground">
      {AI_PRODUCT_NAME} ist für deinen Betrieb noch nicht freigeschaltet.
    </p>
  );
}

/**
 * Whether the active organization has WerkFlow KI, for the loading screens of its pages: they
 * show the notice their page then shows where it has not. The layout's sidebar entry carries the
 * release (`lib/ai/release-gate.ts`), so the browser reads it from there.
 */
export function useKiReleased(): boolean {
  return useShownServerNavEntry()?.href === '/ki';
}
