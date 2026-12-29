'use client';

import type { ReactNode } from 'react';
import { Plus } from 'lucide-react';
import { PageHeaderSlot } from '@/components/shared/page-action';
import { AuftraegeContentSkeleton } from '@/components/loading-states/auftraege-content-skeleton';
import { useOrganization } from '@/components/organization/organization-context';
import { JOB_LIST_REFRESH } from '@/components/auftraege/list/job-list-frame';
import { WORK_PRIMARY, WorkAreaNav } from '@/components/auftraege/work-area-nav';
import { ListPageFrame, ListPageSkeleton } from '@/components/shared/list-page-frame';
import { ROLE_NAMES } from '@/lib/ui/nav-names';
import { RoleName } from '@/components/sidebar/role-name';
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
      summary={null}
      phoneRefresh={{ label: JOB_LIST_REFRESH }}
      nav={<WorkAreaNav />}
      primary={WORK_PRIMARY}
    >
      <AuftraegeContentSkeleton />
    </ListPageSkeleton>
  );
}

/** The office header travels in the same client bundle as its loading view. */
export function OfficeJobList({ children }: { children: ReactNode }) {
  return (
    <ListPageFrame
      icon={<Plus aria-hidden="true" />}
      title={ROLE_NAMES['/auftraege'].office}
      nav={<WorkAreaNav />}
      summary={<PageHeaderSlot />}
      phoneRefresh={{ label: JOB_LIST_REFRESH }}
      primary={{ kind: 'create', ...WORK_PRIMARY }}
    >
      {children}
    </ListPageFrame>
  );
}
