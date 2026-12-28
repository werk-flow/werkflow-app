'use client';

import { createContext, useContext } from 'react';
import { SectionError } from '@/components/ui/section-error';

/** Row actions in a portal live outside the list's inert subtree. Only a stale read provides a retry. */
export const StaleWorkList = createContext<(() => Promise<unknown>) | null>(null);

export function WorkEditRetry() {
  const retry = useContext(StaleWorkList);
  if (!retry) return null;
  return (
    <SectionError title="Die Auftragsliste konnte nicht aktualisiert werden." onRetry={retry}>
      Aktualisiere die Liste, bevor du speicherst.
    </SectionError>
  );
}
