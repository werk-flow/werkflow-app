import type { ReactNode } from 'react';

import { AngeboteNav } from '@/components/angebote/angebote-nav';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';

/**
 * The column, h1 and route links of one offer's page, which still renders content only. The area's
 * lists bring their own (`ListPage`).
 */
export function AngeboteAreaFrame({ children }: { children: ReactNode }) {
  return (
    <PageShell>
      <PageHeader title="Angebote" nav={<AngeboteNav />} />
      <PageBody>{children}</PageBody>
    </PageShell>
  );
}
