'use client';

import { AuftraegeContentSkeleton } from '@/components/loading-states/auftraege-content-skeleton';
import { useOrganization } from '@/components/organization/organization-context';
import { JOB_LIST_REFRESH } from '@/components/auftraege/list/job-list-frame';
import { ListPageSkeleton } from '@/components/shared/list-page-frame';
import { RoleName } from '@/components/sidebar/role-name';
import { WORK_PRIMARY, WorkAreaNav } from '@/components/auftraege/work-area-nav';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';

/** A client component, like the content it frames: the first response carries its markup once, not twice. */
export function AuftraegePageSkeleton() {
  const { activeOrg } = useOrganization();
  const creates = activeOrg !== null && canDoOfficeWork(activeOrg.role);
  return (
    <ListPageSkeleton
      title={<RoleName href="/auftraege" />}
      summary={null}
      phoneRefresh={{label:JOB_LIST_REFRESH}}
      nav={creates ? <WorkAreaNav/> : undefined}
      primary={creates ? WORK_PRIMARY : undefined}
    >
      <AuftraegeContentSkeleton />
    </ListPageSkeleton>
  );
}
