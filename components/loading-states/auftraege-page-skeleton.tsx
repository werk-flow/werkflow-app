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

// Constant parts of the office header: a refresh of the list leaves them as they stand.
const CREATE_ICON = <Plus aria-hidden="true" />;
const AREA_NAV = <WorkAreaNav />;
const SUMMARY_SLOT = <PageHeaderSlot />;
const CREATE_WORK = { kind: 'create' as const, ...WORK_PRIMARY };

/** The office header travels in the same client bundle as its loading view. */
export function OfficeJobList({ children }: { children: ReactNode }) {
  return (
    <ListPageFrame
      icon={CREATE_ICON}
      title={ROLE_NAMES['/auftraege'].office}
      nav={AREA_NAV}
      summary={SUMMARY_SLOT}
      phoneRefresh={{ label: JOB_LIST_REFRESH }}
      primary={CREATE_WORK}
    >
      {children}
    </ListPageFrame>
  );
}
