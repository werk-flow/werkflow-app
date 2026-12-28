import { Suspense, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import { resolvePageMembership } from '@/lib/org/page-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import {
  PageActionButton,
  PageActionProvider,
  PageHeaderSlot,
  PageHeaderSlotProvider,
} from '@/components/shared/page-action';
import { WORK_CREATE_LABEL, WorkAreaNav } from '@/components/auftraege/work-area-nav';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { UrlFlashBanner } from '@/components/ui/banner';
import { ROLE_NAMES } from '@/lib/ui/nav-names';
import { ListPage } from '@/components/shared/list-page';
import { AuftraegePageSkeleton } from '@/components/loading-states/auftraege-page-skeleton';

async function JobListFrame({ children }: { children: ReactNode }) {
  const { membership } = await resolvePageMembership();
  if (membership && !canDoOfficeWork(membership.role))
    return (
      <PageHeaderSlotProvider key={membership.orgId}>
        <ListPage title={ROLE_NAMES['/auftraege'].field} summary={<PageHeaderSlot />}>
          {children}
        </ListPage>
      </PageHeaderSlotProvider>
    );
  return (
    <PageShell>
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
      <PageHeader
        nav={membership && <WorkAreaNav />}
        title={ROLE_NAMES['/auftraege'].office}
        actions={
          membership ? (
            <PageActionButton className="gap-2">
              <Plus className="size-4" />
              <span className="sr-only sm:not-sr-only">{WORK_CREATE_LABEL}</span>
            </PageActionButton>
          ) : undefined
        }
      />
      <PageBody>{children}</PageBody>
    </PageShell>
  );
}

// The create button is usable as soon as the role arrives. The route's loading boundary
// can then keep one copy of the table in place until the page has its rows.
export default function JobListLayout({ children }: { children: ReactNode }) {
  return (
    <PageActionProvider>
      <Suspense fallback={<AuftraegePageSkeleton />}>
        <JobListFrame>{children}</JobListFrame>
      </Suspense>
    </PageActionProvider>
  );
}
