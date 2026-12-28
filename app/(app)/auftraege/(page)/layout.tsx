import { Suspense, type ReactNode } from 'react';
import { resolvePageMembership } from '@/lib/org/page-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { PageActionProvider, PageHeaderSlot, PageHeaderSlotProvider } from '@/components/shared/page-action';
import { WORK_PRIMARY, WorkAreaNav } from '@/components/auftraege/work-area-nav';
import { ListPage } from '@/components/shared/list-page';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { UrlFlashBanner } from '@/components/ui/banner';
import { roleNameOf } from '@/lib/ui/nav-names';
import { AuftraegePageSkeleton } from '@/components/loading-states/auftraege-page-skeleton';

async function JobListFrame({ children }: { children: ReactNode }) {
  const { membership } = await resolvePageMembership();
  const title = membership ? roleNameOf('/auftraege', membership.role) : 'Aufträge';
  return (
    <>
      {membership && (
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
      )}
      {membership && canDoOfficeWork(membership.role) ? (
        <PageHeaderSlotProvider key={membership.orgId}>
          <ListPage
            title={title}
            summary={
              <div className="min-h-5">
                <PageHeaderSlot />
              </div>
            }
            nav={<WorkAreaNav />}
            primary={{ kind: 'create', ...WORK_PRIMARY }}
          >
            {children}
          </ListPage>
        </PageHeaderSlotProvider>
      ) : (
        <PageActionProvider>
          <PageShell>
            <PageHeader title={title} />
            <PageBody>{children}</PageBody>
          </PageShell>
        </PageActionProvider>
      )}
    </>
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
