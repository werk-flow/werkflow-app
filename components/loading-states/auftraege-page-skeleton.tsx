'use client';

import { AuftraegeContentSkeleton } from '@/components/loading-states/auftraege-content-skeleton';
import { useOrganization } from '@/components/organization/organization-context';
import { JOB_LIST_REFRESH } from '@/components/auftraege/list/job-list-frame';
import { ListPageSkeleton } from '@/components/shared/list-page-frame';
import { ROLE_NAMES } from '@/lib/ui/nav-names';
import { RoleName } from '@/components/sidebar/role-name';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';

/** A client component, like the content it frames: the first response carries its markup once, not twice. */
export function AuftraegePageSkeleton() {
  const { activeOrg } = useOrganization();
  const creates = activeOrg !== null && canDoOfficeWork(activeOrg.role);
  if (activeOrg && !creates)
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
      title={<RoleName href="/auftraege" />}
      compactAction={
        creates && (
          <ButtonSkeleton>
            <svg />
            <span className="sr-only sm:not-sr-only">Erstellen</span>
          </ButtonSkeleton>
        )
      }
    >
      <AuftraegeContentSkeleton />
    </ListPageSkeleton>
  );
}
