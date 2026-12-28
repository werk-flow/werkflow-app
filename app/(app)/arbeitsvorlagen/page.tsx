import { Suspense, type ReactElement } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { WorkAreaNav } from '@/components/auftraege/work-area-nav';
import { TEMPLATE_PRIMARY, TemplateSummary } from '@/components/arbeitsvorlagen/template-list-frame';

import { WorkTemplatesContent } from '@/components/arbeitsvorlagen/work-templates-content';
import { WorkTemplatesContentSkeleton } from '@/components/loading-states/work-templates-page-skeleton';
import { PageHeaderSlotProvider } from '@/components/shared/page-action';
import { ListPage } from '@/components/shared/list-page';
import { getCachedMemberships, getCachedUser } from '@/lib/data/cached';
import { getInventoryLocationOptions } from '@/lib/inventory/catalog-actions';
import { resolveActiveOrgId } from '@/lib/org/cookies';
import { getQualificationWorkspace } from '@/lib/qualifications/workspace-actions';
import { getWorkTemplates } from '@/lib/work-templates/actions';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';

async function WorkTemplatesData(): Promise<ReactElement> {
  // These server actions each resolve the cookie-backed active organization.
  // Keep them sequential so Partial Prerendering cannot finish one cookie
  // scope while a sibling lookup is still suspended.
  const templatesResult = await getWorkTemplates();
  const inventoryResult = await getInventoryLocationOptions();
  const qualificationsResult = await getQualificationWorkspace();
  if (!templatesResult.success) {
    if (templatesResult.error === 'not_authorized') redirect('/dashboard');
    if (['not_authenticated', 'no_active_org', 'not_a_member'].includes(templatesResult.error))
      redirect('/login');
  }
  const read =
    templatesResult.success && inventoryResult.success && qualificationsResult.success
      ? {
          initialTemplates: templatesResult.data,
          inventoryLocations: inventoryResult.locations,
          capabilities: qualificationsResult.data.capabilities.filter((capability) => !capability.retiredAt),
        }
      : null;
  return <WorkTemplatesContent read={read} />;
}

export default async function WorkTemplatesPage(): Promise<ReactElement> {
  // The header with the create action paints before the data. Gate it on the
  // role here so the button never shows to someone the data load would redirect
  // away; WorkTemplatesData still enforces authorization itself.
  const [
    {
      data: { user },
    },
    cookieStore,
  ] = await Promise.all([getCachedUser(), cookies()]);
  if (!user) redirect('/login');
  const [activeOrgId, memberships] = await Promise.all([
    resolveActiveOrgId(cookieStore, user.id),
    getCachedMemberships(user.id),
  ]);
  if (!activeOrgId) redirect('/login');
  const currentUserRole = memberships.find((membership) => membership.orgId === activeOrgId)?.role;
  if (currentUserRole === undefined || !canDoOfficeWork(currentUserRole)) redirect('/dashboard');

  return (
    <PageHeaderSlotProvider key={activeOrgId}>
      <ListPage
        title="Arbeitsvorlagen"
        summary={<TemplateSummary />}
        nav={<WorkAreaNav />}
        primary={{ kind: 'create', ...TEMPLATE_PRIMARY }}
      >
        <Suspense fallback={<WorkTemplatesContentSkeleton />}>
          <WorkTemplatesData />
        </Suspense>
      </ListPage>
    </PageHeaderSlotProvider>
  );
}
