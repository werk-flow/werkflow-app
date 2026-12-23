import { Suspense } from 'react';
import { redirect } from 'next/navigation';

import { parseListPage } from '@/lib/ui/list-pagination';
import { type ListSearchParams } from '@/lib/jobs/list-page';
import { readCustomerPage } from '@/lib/clients/list-page-server';
import { customerListViewSchema } from '@/lib/clients/list-page';
import { resolvePageMembership } from '@/lib/org/page-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { ListPage, ListPageContent } from '@/components/shared/list-page';
import { KundenActions, KundenFrame, KundenContent } from '@/components/kunden/kunden-content';
import { KundenContentSkeleton } from '@/components/loading-states/kunden-content-skeleton';
import { UrlFlashBanner } from '@/components/ui/banner';

async function KundenData({
  activeOrgId,
  scopeKey,
  searchParams,
}: {
  activeOrgId: string;
  scopeKey: string;
  searchParams: Promise<ListSearchParams>;
}) {
  const params = await searchParams;
  const search = typeof params.q === 'string' ? params.q.trim().slice(0, 250) : '';
  const page = parseListPage(typeof params.page === 'string' ? params.page : undefined);
  const view = customerListViewSchema.catch('aktiv').parse(params.ansicht);
  const data = await readCustomerPage({ organizationId: activeOrgId, page, search, view }).catch(() => null);

  // The component keys its list by scope, page and search itself so the
  // search input and pending navigation survive each committed change.
  return (
    <KundenContent
      scopeKey={scopeKey}
      organizationId={activeOrgId}
      clients={data?.clients ?? null}
      page={page}
      total={data?.total ?? 0}
      searchQuery={search}
      view={view}
    />
  );
}
export default async function KundenPage({
  searchParams = Promise.resolve({}),
}: {
  searchParams?: Promise<ListSearchParams>;
}) {
  const { user, membership } = await resolvePageMembership();

  if (!membership) {
    return (
      <ListPage title="Kunden">
        <ListPageContent
          results={{
            kind: 'ready',
            content: <p className="text-muted-foreground">Bitte wähle zuerst eine Organisation aus.</p>,
          }}
        />
      </ListPage>
    );
  }

  const activeOrgId = membership.orgId;
  const currentUserRole = membership.role;
  if (!canDoOfficeWork(currentUserRole)) {
    redirect('/dashboard');
  }

  return (
    <KundenActions>
      <Suspense fallback={null}>
        <UrlFlashBanner
          paramKey="deleted_client"
          messageTemplate="Kunde „{name}“ wurde erfolgreich gelöscht."
        />
      </Suspense>

      <Suspense
        fallback={
          <KundenFrame summary={null}>
            <KundenContentSkeleton />
          </KundenFrame>
        }
      >
        <KundenData
          activeOrgId={activeOrgId}
          scopeKey={`${activeOrgId}:${user.id}:${currentUserRole}`}
          searchParams={searchParams}
        />
      </Suspense>
    </KundenActions>
  );
}
