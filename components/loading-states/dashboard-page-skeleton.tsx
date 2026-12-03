'use client';

import { DashboardContentSkeleton } from '@/components/loading-states/dashboard-content-skeleton';
import { OfficeStartPageSkeleton } from '@/components/loading-states/office-start-page-skeleton';
import { useActiveOrgRole } from '@/components/organization/organization-context';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { isManagerRole } from '@/lib/roles';

/** The start page while it loads: the office's calendar with its tasks, or the dashboard of everyone else. */
export function DashboardPageSkeleton() {
  const role = useActiveOrgRole();
  if (role && isManagerRole(role)) return <OfficeStartPageSkeleton />;
  return (
    <PageShell>
      <PageHeader title="Dashboard" />
      <PageBody>
        <DashboardContentSkeleton />
      </PageBody>
    </PageShell>
  );
}
