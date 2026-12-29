'use client';

import { Activity, type ReactNode, createContext, useContext } from 'react';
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

/** Suspend the calendar's modal while the retry below it is needed. Keep the entered reason. */
export function WorkPlanningWarning({ children }: { children: ReactNode }) {
  const retry = useContext(StaleWorkList);
  return <Activity mode={retry ? 'hidden' : 'visible'}>{children}</Activity>;
}
