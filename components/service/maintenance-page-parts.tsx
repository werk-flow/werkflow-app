import type { ReactNode } from 'react';

import { SectionTitle } from '@/components/shared/section-title';

/** The completed visits below the workspace. */
export function MaintenanceVisitsSection({ children }: { children: ReactNode }) {
  return (
    <section aria-labelledby="service-reports-heading" className="mt-6 space-y-3">
      <SectionTitle as="h2" id="service-reports-heading" className="leading-6 text-foreground">
        Abgeschlossene Wartungsbesuche
      </SectionTitle>
      {children}
    </section>
  );
}
