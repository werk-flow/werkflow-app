import { Suspense, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import { resolvePageMembership } from '@/lib/org/page-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { PageActionButton, PageActionProvider } from '@/components/shared/page-action';
import { WORK_CREATE_LABEL, WorkAreaNav } from '@/components/auftraege/work-area-nav';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { UrlFlashBanner } from '@/components/ui/banner';
import { roleNameOf } from '@/lib/ui/nav-names';
import { AuftraegeHeaderSkeleton } from '@/components/loading-states/auftraege-page-skeleton';

async function JobListHeader() {
  const { membership } = await resolvePageMembership();
  if (!membership) return <PageHeader title="Aufträge" />;
  const isAdminOrManager = canDoOfficeWork(membership.role);
  return (
    <>
      <Suspense fallback={null}>
        <UrlFlashBanner
          paramKey="deleted_job"
          messageTemplate="Auftrag „{name}“ wurde erfolgreich gelöscht."
        />
      </Suspense>
      <Suspense fallback={null}>
        <UrlFlashBanner
          paramKey="deleted_project"
          messageTemplate="Projekt „{name}“ wurde erfolgreich gelöscht."
        />
      </Suspense>
      <PageHeader
        nav={isAdminOrManager && <WorkAreaNav />}
        title={roleNameOf('/auftraege', membership.role)}
        actions={
          isAdminOrManager ? (
            <PageActionButton className="gap-2">
              <Plus className="size-4" />
              <span className="sr-only sm:not-sr-only">{WORK_CREATE_LABEL}</span>
            </PageActionButton>
          ) : undefined
        }
      />
    </>
  );
}

// The create button is usable as soon as the role arrives. The route's loading boundary
// can then keep one copy of the table in place until the page has its rows.
export default function JobListLayout({ children }: { children: ReactNode }) {
  return (
    <PageActionProvider>
      <PageShell>
        <Suspense fallback={<AuftraegeHeaderSkeleton />}>
          <JobListHeader />
        </Suspense>
        <PageBody>{children}</PageBody>
      </PageShell>
    </PageActionProvider>
  );
}
