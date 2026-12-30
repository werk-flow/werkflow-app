'use client';

import type { ReactElement } from 'react';

import { WorkerStartSkeleton } from '@/components/dashboard/worker-start-skeleton';
import { OfficeStartPageSkeleton } from '@/components/loading-states/office-start-page-skeleton';
import { OnCallNowSkeleton } from '@/components/loading-states/on-call-now-skeleton';
import { ListDay } from '@/components/shared/list-day';
import { useOrganization } from '@/components/organization/organization-context';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { RoleName } from '@/components/sidebar/role-name';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';

/** The start page while it loads, as the caller's role then gets it. */
export function DashboardPageSkeleton(): ReactElement {
  const { activeOrg } = useOrganization();
  if (activeOrg && canDoOfficeWork(activeOrg.role)) return <OfficeStartPageSkeleton />;
  return (
    <PageShell>
      <PageHeader title={<RoleName href="/dashboard" />} />
      <PageBody className="md:px-8 2xl:px-10">
        <ListDay onCall={<OnCallNowSkeleton />}>
          <WorkerStartSkeleton />
        </ListDay>
      </PageBody>
    </PageShell>
  );
}
