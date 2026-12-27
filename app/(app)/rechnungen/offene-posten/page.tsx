import { redirect } from 'next/navigation';
import { Suspense } from 'react';

import { OpenItemsContent } from '@/components/rechnungen/open-items-content';
import { OpenItemsPageSkeleton } from '@/components/rechnungen/open-items-page-skeleton';
import { readOpenItemFigures, readOpenItemPage } from '@/lib/invoices/open-item-reads';
import { parseOpenItemListQuery } from '@/lib/invoices/open-items';
import { logError } from '@/lib/logging';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { resolvePageMembership } from '@/lib/org/page-context';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** The list and the figures are two reads: one can fail and leave the other on the screen. */
async function OpenItemsData({
  actorId,
  organizationId,
  searchParams,
}: {
  actorId: string;
  organizationId: string;
  searchParams: SearchParams;
}) {
  const query = parseOpenItemListQuery(await searchParams);
  const failed = (error: unknown) => {
    logError('offene_posten.read_failed', error);
    return null;
  };
  const [page, figures] = await Promise.all([
    readOpenItemPage(actorId, organizationId, query).catch(failed),
    readOpenItemFigures(actorId, organizationId).catch(failed),
  ]);
  return <OpenItemsContent key={organizationId} page={page} figures={figures} query={query} />;
}

export default async function OpenItemsPage({
  searchParams = Promise.resolve({}),
}: {
  searchParams?: SearchParams;
}) {
  const { user, membership } = await resolvePageMembership();
  // Who owes what is an office record: a field worker and a project lead never open this page.
  if (!membership || !canDoOfficeWork(membership.role)) redirect('/dashboard');

  return (
    <Suspense fallback={<OpenItemsPageSkeleton />}>
      <OpenItemsData actorId={user.id} organizationId={membership.orgId} searchParams={searchParams} />
    </Suspense>
  );
}
