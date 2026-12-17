import type { ReactElement } from 'react';
import Link from 'next/link';

import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import type { WorkHandoverWorkspace } from '@/lib/work-handover/types';

/**
 * The empty selection names what the reviewer does first, where. The server page
 * renders it, so the review's script, which every job page prefetches, stays without it.
 */
export function WorkHandoverNextStep({
  targetType,
  href,
}: {
  targetType: WorkHandoverWorkspace['targetType'];
  /** The job or project page, where the next step happens. */
  href: string;
}): ReactElement {
  return (
    <EmptyState
      title="Noch keine Unterlagen zum Übergeben"
      reason={
        targetType === 'job'
          ? 'Gib zuerst im Auftrag einen Arbeitsnachweis für die Kundendokumentation frei. Danach wählst du ihn hier aus.'
          : 'Gib zuerst im Projekt einen Arbeitsnachweis für die Kundendokumentation frei oder übergib einen seiner Aufträge. Danach wählst du hier aus.'
      }
      action={
        <Button variant="outline" asChild>
          <Link href={href}>{targetType === 'job' ? 'Auftrag öffnen' : 'Projekt öffnen'}</Link>
        </Button>
      }
    />
  );
}
