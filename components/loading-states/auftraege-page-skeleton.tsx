'use client';

import { AuftraegeContentSkeleton } from '@/components/loading-states/auftraege-content-skeleton';
import { useOrganization } from '@/components/organization/organization-context';
import { JOB_LIST_REFRESH } from '@/components/auftraege/list/job-list-frame';
import { WORK_CREATE_LABEL, WorkAreaNav } from '@/components/auftraege/work-area-nav';
import { ListPageSkeleton } from '@/components/shared/list-page-frame';
import { ROLE_NAMES } from '@/lib/ui/nav-names';
import { RoleName } from '@/components/sidebar/role-name';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';

/** A client component, like the content it frames: the first response carries its markup once, not twice. */
export function AuftraegePageSkeleton() {
  const { activeOrg } = useOrganization();
  if (!activeOrg)
    return (
      <ListPageSkeleton title={<RoleName href="/auftraege" />}>
        <AuftraegeContentSkeleton />
      </ListPageSkeleton>
    );
  if (!canDoOfficeWork(activeOrg.role))
    return (
      <ListPageSkeleton
        title={ROLE_NAMES['/auftraege'].field}
        summary={null}
        phoneRefresh={{ label: JOB_LIST_REFRESH }}
      >
        <AuftraegeContentSkeleton />
      </ListPageSkeleton>
    );
  return (
    <ListPageSkeleton
      title={ROLE_NAMES['/auftraege'].office}
      nav={<WorkAreaNav />}
      compactAction={
        <ButtonSkeleton>
          <svg />
          <span className="sr-only sm:not-sr-only">{WORK_CREATE_LABEL}</span>
        </ButtonSkeleton>
      }
    >
      <AuftraegeContentSkeleton />
    </ListPageSkeleton>
  );
}
