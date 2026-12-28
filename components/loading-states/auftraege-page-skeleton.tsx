'use client';

import { AuftraegeContentSkeleton } from '@/components/loading-states/auftraege-content-skeleton';
import { useOrganization } from '@/components/organization/organization-context';
import { WORK_PRIMARY, WorkAreaNav } from '@/components/auftraege/work-area-nav';
import { ListPageSkeleton } from '@/components/shared/list-page-frame';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { RoleName } from '@/components/sidebar/role-name';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';

export function AuftraegePageSkeleton() {
  const { activeOrg } = useOrganization();
  if (activeOrg && canDoOfficeWork(activeOrg.role))
    return (
      <ListPageSkeleton title="Aufträge" nav={<WorkAreaNav />} summary={null} primary={WORK_PRIMARY}>
        <AuftraegeContentSkeleton />
      </ListPageSkeleton>
    );
  return (
    <PageShell>
      <PageHeader title={<RoleName href="/auftraege" />} />
      <PageBody>
        <AuftraegeContentSkeleton />
      </PageBody>
    </PageShell>
  );
}
