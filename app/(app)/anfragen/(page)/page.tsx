import { RegionLoadError } from '@/components/shared/region-load-error';
import { Suspense } from 'react';
import { redirect } from 'next/navigation';

import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { logError } from '@/lib/logging';
import { resolvePageMembership } from '@/lib/org/page-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { parseRequestListQuery } from '@/lib/requests/list-page';
import { readRequestPage } from '@/lib/requests/list-page-server';
import { AnfragenContent } from '@/components/anfragen/anfragen-content';
import { CreateRequestDialog } from '@/components/anfragen/create-request-dialog';
import { PageActionUnavailable } from '@/components/shared/page-action';
import { AnfragenContentSkeleton } from '@/components/loading-states/anfragen-page-skeleton';
import { ListPage, ListPageContent } from '@/components/shared/list-page';
import { REQUEST_LIST } from '@/components/anfragen/request-list-copy';
import { getManagerAssigneeOptions } from '@/lib/members/manager-assignees';

async function requestList({
  activeOrgId,
  searchParams,
}: {
  activeOrgId: string;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = parseRequestListQuery(await searchParams);
  const page = await readRequestPage(activeOrgId, query).catch((error: unknown) => {
    logError('anfragen.page.read_failed', error);
    return null;
  });
  return { page, query };
}

async function AnfragenData({
  activeOrgId,
  data,
}: {
  activeOrgId: string;
  data: ReturnType<typeof requestList>;
}) {
  const { page, query } = await data;
  if (!page) return <AnfragenContent activeOrgId={activeOrgId} query={query} failed />;
  return (
    <AnfragenContent
      activeOrgId={activeOrgId}
      query={query}
      entries={page.entries}
      total={page.total}
      hasAnyRequest={page.hasAnyRequest}
    />
  );
}

async function CreateRequestDialogData({
  activeOrgId,
  currentUserId,
}: {
  activeOrgId: string;
  currentUserId: string;
}) {
  const admin = createSupabaseAdminClient();

  const assignees = await getManagerAssigneeOptions(admin, activeOrgId);

  if (!assignees.success) {
    return (
      <>
        <PageActionUnavailable />
        <RegionLoadError title="Die Zuständigen für neue Anfragen konnten nicht geladen werden" />
      </>
    );
  }
  return <CreateRequestDialog assignees={assignees.options} currentUserId={currentUserId} />;
}

export default async function AnfragenPage({
  searchParams = Promise.resolve({}),
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { user, membership } = await resolvePageMembership();

  if (!membership) {
    return (
      <ListPage title={REQUEST_LIST.title}>
        <ListPageContent
          results={{
            kind: 'empty',
            empty: {
              title: 'Noch keine Organisation ausgewählt',
              reason: 'Anfragen gehören zu einer Organisation.',
              nextStep: 'Wähle zuerst eine Organisation aus.',
            },
          }}
        />
      </ListPage>
    );
  }

  const activeOrgId = membership.orgId;
  if (!canDoOfficeWork(membership.role)) {
    redirect('/dashboard');
  }

  const data = requestList({ activeOrgId, searchParams });
  return (
    <ListPage
      summary={data.then(({ page }) => page && `${page.total} ${page.total === 1 ? 'Anfrage' : 'Anfragen'}`)}
      title={REQUEST_LIST.title}
      primary={{
        kind: 'create',
        docked: true,
        label: REQUEST_LIST.create,
        dialog: <CreateRequestDialogData activeOrgId={activeOrgId} currentUserId={user.id} />,
      }}
    >
      <Suspense fallback={<AnfragenContentSkeleton />}>
        <AnfragenData activeOrgId={activeOrgId} data={data} />
      </Suspense>
    </ListPage>
  );
}
