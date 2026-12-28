'use client';

import { AuftraegeContentSkeleton } from '@/components/loading-states/auftraege-content-skeleton';
import { useOrganization } from '@/components/organization/organization-context';
import { WORK_CREATE_LABEL, WorkAreaNav } from '@/components/auftraege/work-area-nav';
import { ListPageSkeleton } from '@/components/shared/list-page-frame';
import { ROLE_NAMES } from '@/lib/ui/nav-names';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { RoleName } from '@/components/sidebar/role-name';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';

/** A client component, like the content it frames: the first response carries its markup once, not twice. */
export function AuftraegePageSkeleton() {
  const { activeOrg } = useOrganization();
  const creates = activeOrg !== null && canDoOfficeWork(activeOrg.role);
  if (activeOrg && !creates)
    return (
      <ListPageSkeleton title={ROLE_NAMES['/auftraege'].field} summary={null}>
        <AuftraegeContentSkeleton />
      </ListPageSkeleton>
    );
  return (
    <PageShell>
      <PageHeader
        nav={creates && <WorkAreaNav />}
        title={<RoleName href="/auftraege" />}
        actions={
          creates && (
            <ButtonSkeleton>
              <svg />
              <span className="sr-only sm:not-sr-only">{WORK_CREATE_LABEL}</span>
            </ButtonSkeleton>
          )
        }
      />

      <PageBody>
        <AuftraegeContentSkeleton />
      </PageBody>
    </PageShell>
  );
}
