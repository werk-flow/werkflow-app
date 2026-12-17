'use client';

import { FileCheck2, Plus } from 'lucide-react';
import type { ReactNode } from 'react';

import { SectionTitle } from '@/components/shared/section-title';
import { SubpageHeader } from '@/components/shared/subpage-header';
import { Button } from '@/components/ui/button';

// What the Wartung page and its skeleton both render around the data.

/** The title row. */
export function MaintenanceHeader({ actions }: { actions: ReactNode }) {
  return (
    <SubpageHeader
      title="Wartung"
      description="Wiederkehrende Wartung pro Einsatzort planen, fällige Arbeit in Aufträge überführen und mit versionierten Nachweisen abschließen."
      actions={actions}
    />
  );
}

/** Both create buttons, disabled until `open` can answer: the page is loading. */
export function MaintenanceHeaderButtons({ open }: { open?: (dialog: 'coverage' | 'plan') => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" disabled={!open} onClick={() => open?.('coverage')}>
        <FileCheck2 className="size-4" />
        Wartungsvertrag erfassen
      </Button>
      <Button disabled={!open} onClick={() => open?.('plan')}>
        <Plus className="size-4" />
        Wartungsplan anlegen
      </Button>
    </div>
  );
}

/** The completed visits below the workspace. */
export function MaintenanceVisitsSection({ children }: { children: ReactNode }) {
  return (
    <section aria-labelledby="service-reports-heading" className="space-y-3">
      <SectionTitle id="service-reports-heading" className="leading-6 text-foreground">
        Abgeschlossene Wartungsbesuche
      </SectionTitle>
      {children}
    </section>
  );
}
