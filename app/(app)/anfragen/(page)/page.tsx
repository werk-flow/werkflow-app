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
import { AnfragenContentSkeleton } from '@/components/loading-states/anfragen-page-skeleton';
import { PageActionProvider, PageActionUnavailable } from '@/components/shared/page-action';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { Skeleton } from '@/components/ui/skeleton';
import { getManagerAssigneeOptions } from '@/lib/members/profile-name';

async function AnfragenData({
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
  if (!page) {
    return <RegionLoadError title="Die Anfragen konnten nicht geladen werden" />;
  }
  return <AnfragenContent {...page} query={query} />;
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
      <PageShell>
        <PageHeader title="Anfragen" />
        <PageBody>
          <p className="text-muted-foreground">Bitte wähle zuerst eine Organisation aus.</p>
        </PageBody>
      </PageShell>
    );
  }

  const activeOrgId = membership.orgId;
  if (!canDoOfficeWork(membership.role)) {
    redirect('/dashboard');
  }

  return (
    <PageActionProvider>
      <PageShell>
        <PageHeader
          title="Anfragen"
          actions={
            <Suspense fallback={<Skeleton className="h-9 w-32" />}>
              <CreateRequestDialogData activeOrgId={activeOrgId} currentUserId={user.id} />
            </Suspense>
          }
        />

        <PageBody>
          <Suspense fallback={<AnfragenContentSkeleton />}>
            <AnfragenData activeOrgId={activeOrgId} searchParams={searchParams} />
          </Suspense>
        </PageBody>
      </PageShell>
    </PageActionProvider>
  );
}
