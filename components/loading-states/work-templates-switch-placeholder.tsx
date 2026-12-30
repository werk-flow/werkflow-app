'use client';

import { useOrganization } from '@/components/organization/organization-context';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { Skeleton } from '@/components/ui/skeleton';
import { TabStripSkeleton } from '@/components/ui/tab-strip-skeleton';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';

/** Reserve the list frame without pulling its toolbar and actions into every role's start-up. */
export function WorkTemplatesSwitchPlaceholder() {
  const { activeOrg } = useOrganization();
  const content = <Skeleton className="h-64 w-full" />;
  if (!activeOrg || !canDoOfficeWork(activeOrg.role)) return content;

  return (
    <PageShell pattern="list-page">
      <PageHeader
        pattern="list-page"
        title="Arbeitsvorlagen"
        subtitle={<Skeleton className="mb-4 h-5 w-24 md:mb-0" />}
        actions={<Skeleton className="h-9 w-24" />}
        nav={<TabStripSkeleton labels={['Aufträge', 'Arbeitsvorlagen']} />}
      />
      <PageBody>{content}</PageBody>
      <div className="shrink-0 border-t px-4 py-2.5 pb-3 md:hidden">
        <Skeleton className="h-13 w-full" />
      </div>
    </PageShell>
  );
}
