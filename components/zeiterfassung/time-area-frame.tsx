import type { ReactNode } from 'react';

import { PageHeaderSlot, PageHeaderSlotProvider } from '@/components/shared/page-action';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';

/**
 * The time area's head and scroll region around each of its pages. A page puts its action into the
 * head's slots, beside the title and on a phone as an icon, so whoever mounts one alone mounts it in here.
 */
export function TimeAreaFrame({ nav, children }: { nav: ReactNode; children: ReactNode }) {
  return (
    <PageHeaderSlotProvider>
      <PageShell pattern="list-page">
        <PageHeader
          pattern="list-page"
          title="Zeiterfassung"
          actions={<PageHeaderSlot />}
          phoneAction={<PageHeaderSlot phone />}
          nav={nav}
        />
        <PageBody>{children}</PageBody>
      </PageShell>
    </PageHeaderSlotProvider>
  );
}
