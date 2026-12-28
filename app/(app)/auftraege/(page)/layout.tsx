import { Suspense, type ReactNode } from 'react';
import { resolvePageMembership } from '@/lib/org/page-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { PageActionProvider, PageHeaderSlot, PageHeaderSlotProvider } from '@/components/shared/page-action';
import { WORK_PRIMARY, WorkAreaNav } from '@/components/auftraege/work-area-nav';
import { ListPage } from '@/components/shared/list-page';
import { JOB_LIST_REFRESH } from '@/components/auftraege/list/job-list-frame';
import { UrlFlashBanner } from '@/components/ui/banner';
import { roleNameOf } from '@/lib/ui/nav-names';
import { AuftraegePageSkeleton } from '@/components/loading-states/auftraege-page-skeleton';

async function JobListFrame({ children }: { children: ReactNode }) {
  const { membership } = await resolvePageMembership();
  const title = membership ? roleNameOf('/auftraege', membership.role) : 'Aufträge';
  if (!membership || !canDoOfficeWork(membership.role))
    return (
      <PageActionProvider>
        <PageHeaderSlotProvider key={membership?.orgId}>
          <ListPage title={title} summary={<PageHeaderSlot />} phoneRefresh={{ label: JOB_LIST_REFRESH }}>
            {children}
          </ListPage>
        </PageHeaderSlotProvider>
      </PageActionProvider>
    );
  return (
    <PageHeaderSlotProvider key={membership.orgId}>
      <Suspense fallback={null}>
        <UrlFlashBanner
          paramKey="deleted_job"
          messageTemplate="Auftrag „{name}“ wurde erfolgreich gelöscht."
        />
        <UrlFlashBanner
          paramKey="deleted_project"
          messageTemplate="Projekt „{name}“ wurde erfolgreich gelöscht."
        />
      </Suspense>
      <ListPage
        title={title}
        summary={<PageHeaderSlot />}
        phoneRefresh={{ label: JOB_LIST_REFRESH }}
        nav={<WorkAreaNav />}
        primary={{ kind: 'create', ...WORK_PRIMARY }}
      >
        {children}
      </ListPage>
    </PageHeaderSlotProvider>
  );
}

// The create button is usable as soon as the role arrives, before the list read finishes.
export default function JobListLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<AuftraegePageSkeleton />}>
      <JobListFrame>{children}</JobListFrame>
    </Suspense>
  );
}
