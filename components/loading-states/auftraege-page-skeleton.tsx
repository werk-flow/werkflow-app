'use client';

import { AuftraegeContentSkeleton } from '@/components/loading-states/auftraege-content-skeleton';
import { useOrganization } from '@/components/organization/organization-context';
import { WORK_CREATE_LABEL, WorkAreaNav } from '@/components/auftraege/work-area-nav';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { RoleName } from '@/components/sidebar/role-name';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';

/** A client component, like the content it frames: the first response carries its markup once, not twice. */
export function AuftraegeHeaderSkeleton() {
  const { activeOrg } = useOrganization();
  const creates = activeOrg !== null && canDoOfficeWork(activeOrg.role);
  return (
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
  );
}

export function AuftraegePageSkeleton() {
  return (
    <PageShell>
      <AuftraegeHeaderSkeleton />
      <PageBody>
        <AuftraegeContentSkeleton />
      </PageBody>
    </PageShell>
  );
}
