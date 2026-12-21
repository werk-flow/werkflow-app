import type { ReactElement, ReactNode } from 'react';

import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { TabStripSkeleton } from '@/components/ui/tab-strip-skeleton';

/**
 * Org-switch overlay for an area with subpages (Zeiterfassung, Service): the
 * area `layout.tsx` shape (title, route-tab strip, padded scroll body)
 * around the subpage's own content skeleton. Route `loading.tsx` files render
 * the content skeleton alone, because there the real layout stays mounted.
 */
export function AreaPageSkeleton({
  title,
  tabCount,
  children,
}: {
  title: string;
  tabCount: number;
  children: ReactNode;
}): ReactElement {
  return (
    <PageShell>
      <PageHeader title={title} nav={<TabStripSkeleton count={tabCount} />} />
      <PageBody>{children}</PageBody>
    </PageShell>
  );
}
