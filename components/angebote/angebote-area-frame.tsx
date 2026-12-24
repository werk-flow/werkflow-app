import type { ReactNode } from 'react';

import { AngeboteNav } from '@/components/angebote/angebote-nav';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';

/**
 * The column, h1 and route links of the area's routes that still render content only: the three
 * catalogs and one offer. The offer list brings its own (`ListPage`); a route that adopts a page frame
 * drops its `layout.tsx`, and the last one takes this file with it.
 */
export function AngeboteAreaFrame({ children }: { children: ReactNode }) {
  return (
    <PageShell>
      <PageHeader title="Angebote" nav={<AngeboteNav />} />
      <PageBody>{children}</PageBody>
    </PageShell>
  );
}
