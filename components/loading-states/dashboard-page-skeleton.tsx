'use client';

import type { ReactElement } from 'react';

import { OfficeGreeting } from '@/components/dashboard/office-greeting';
import { WeeklyFiguresFrame } from '@/components/dashboard/weekly-figures-frame';
import { WorkerStartBody, WorkerStartSkeleton } from '@/components/dashboard/worker-start-skeleton';
import { DashboardContentSkeleton } from '@/components/loading-states/dashboard-content-skeleton';
import { OfficeStartPanesSkeleton } from '@/components/loading-states/office-start-page-skeleton';
import { OnCallNowSkeleton } from '@/components/loading-states/on-call-now-skeleton';
import { ListDay } from '@/components/shared/list-day';
import { ListDayPage } from '@/components/shared/list-day-page';
import { useOrganization } from '@/components/organization/organization-context';
import { ListPanesPage, ListPanesPlain } from '@/components/shared/list-panes';
import { RoleName } from '@/components/sidebar/role-name';
import { useUserProfile } from '@/components/user/user-profile-context';
import { useMountedWallClockTick } from '@/hooks/use-wall-clock-tick';
import { canAdminister } from '@/lib/org/can-administer';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { greetingWords } from '@/lib/ui/greeting';

/** The start page while it loads, as the caller's role then gets it. */
export function DashboardPageSkeleton(): ReactElement {
  const { activeOrg } = useOrganization();
  if (activeOrg && canDoOfficeWork(activeOrg.role)) {
    return (
      <ListPanesPage title={<OfficeGreetingLoading />}>
        <OfficeStartPanesSkeleton figures={canAdminister(activeOrg.role) && <WeeklyFiguresFrame />} />
      </ListPanesPage>
    );
  }
  if (activeOrg?.role !== 'employee') {
    return (
      <ListPanesPage title={<RoleName href="/dashboard" />}>
        <ListPanesPlain>
          <DashboardContentSkeleton />
        </ListPanesPlain>
      </ListPanesPage>
    );
  }
  return (
    <EmployeeStartLoading>
      <ListDay onCall={<OnCallNowSkeleton employeeDay />}>
        <WorkerStartSkeleton />
      </ListDay>
    </EmployeeStartLoading>
  );
}

/** Inside the app the browser knows the hour, so the greeting stands at once; a page load waits for hydration. */
function OfficeGreetingLoading() {
  const now = useMountedWallClockTick(60 * 60 * 1000);
  return <OfficeGreeting words={now === null ? null : greetingWords(new Date(now))} />;
}

function EmployeeStartLoading({ children }: { children: ReactElement }) {
  const { profile } = useUserProfile();
  return (
    <ListDayPage title={<RoleName href="/dashboard" />}>
      <WorkerStartBody firstName={profile?.firstName ?? null}>{children}</WorkerStartBody>
    </ListDayPage>
  );
}
