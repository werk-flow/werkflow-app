'use client';

import type { ReactElement } from 'react';

import { WorkerStartBody, WorkerStartSkeleton } from '@/components/dashboard/worker-start-skeleton';
import { OfficeStartPageSkeleton } from '@/components/loading-states/office-start-page-skeleton';
import { OnCallNowSkeleton } from '@/components/loading-states/on-call-now-skeleton';
import { ListDay } from '@/components/shared/list-day';
import { useOrganization } from '@/components/organization/organization-context';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { RoleName } from '@/components/sidebar/role-name';
import { useUserProfile } from '@/components/user/user-profile-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';

/** The start page while it loads, as the caller's role then gets it. */
export function DashboardPageSkeleton(): ReactElement {
  const { activeOrg } = useOrganization();
  if (activeOrg && canDoOfficeWork(activeOrg.role)) return <OfficeStartPageSkeleton />;
  const employeeDay = activeOrg?.role === 'employee';
  const day = (
    <ListDay
      onCall={
        employeeDay ? (
          <OnCallNowSkeleton employeeDay />
        ) : (
          <div className="border-t pt-2">
            <OnCallNowSkeleton />
          </div>
        )
      }
    >
      <WorkerStartSkeleton />
    </ListDay>
  );
  if (!employeeDay) {
    return (
      <PageShell>
        <PageHeader title={<RoleName href="/dashboard" />} />
        <PageBody className="md:px-8 2xl:px-10">{day}</PageBody>
      </PageShell>
    );
  }
  return <EmployeeStartLoading>{day}</EmployeeStartLoading>;
}

function EmployeeStartLoading({ children }: { children: ReactElement }) {
  const { profile } = useUserProfile();
  return (
    <PageShell pattern="list-page">
      <div className="shrink-0 md:sr-only">
        <PageHeader pattern="list-page" title={<RoleName href="/dashboard" />} />
      </div>
      <WorkerStartBody firstName={profile?.firstName ?? null}>{children}</WorkerStartBody>
    </PageShell>
  );
}
