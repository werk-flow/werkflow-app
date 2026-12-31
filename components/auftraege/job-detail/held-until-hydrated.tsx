'use client';

import type { ReactNode } from 'react';

import { useHydrated } from '@/hooks/use-hydrated';

/**
 * The office's job page is on the screen before its code has arrived (`job-detail-content-loader.tsx`).
 * A press in that time does nothing, and a typed step vanishes when the code takes over. Until then
 * the browser itself refuses both. Links work without the code and stay usable.
 */
export function HeldUntilHydrated({ children }: { children: ReactNode }) {
  const hydrated = useHydrated();
  return (
    <fieldset role="none" disabled={!hydrated} className="contents">
      {children}
    </fieldset>
  );
}
