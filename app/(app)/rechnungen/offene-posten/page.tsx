import { redirect } from 'next/navigation';
import { Suspense } from 'react';

import { OPEN_ITEMS_HEAD } from '@/components/rechnungen/invoice-area';
import { OpenItemsContent } from '@/components/rechnungen/open-items-content';
import { OpenItemsListSkeleton } from '@/components/rechnungen/open-items-parts';
import { ListPage } from '@/components/shared/list-page';
import { readOpenItemFigures, readOpenItemPage } from '@/lib/invoices/open-item-reads';
import { openItemSummary, parseOpenItemListQuery } from '@/lib/invoices/open-items';
import { logError } from '@/lib/logging';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { resolvePageMembership } from '@/lib/org/page-context';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** The list and the figures are two reads: one can fail and leave the other on the screen. */
async function openItems(actorId: string, organizationId: string, searchParams: SearchParams) {
  const query = parseOpenItemListQuery(await searchParams);
  const failed = (error: unknown) => {
    logError('offene_posten.read_failed', error);
    return null;
  };
  const [page, figures] = await Promise.all([
    readOpenItemPage(actorId, organizationId, query).catch(failed),
    readOpenItemFigures(actorId, organizationId).catch(failed),
  ]);
  return { page, figures, query };
}

async function OpenItemsData({ data }: { data: ReturnType<typeof openItems> }) {
  const { page, figures, query } = await data;
  return <OpenItemsContent page={page} figures={figures} query={query} />;
}

export default async function OpenItemsPage({
  searchParams = Promise.resolve({}),
}: {
  searchParams?: SearchParams;
}) {
  const { user, membership } = await resolvePageMembership();
  // Who owes what is an office record: a field worker and a project lead never open this page.
  if (!membership || !canDoOfficeWork(membership.role)) redirect('/dashboard');

  const data = openItems(user.id, membership.orgId, searchParams);
  return (
    <ListPage
      title={OPEN_ITEMS_HEAD.title}
      nav={OPEN_ITEMS_HEAD.nav}
      phoneRefresh={OPEN_ITEMS_HEAD.phoneRefresh}
      summary={data.then(({ figures, query }) => figures && openItemSummary(query.side, figures[query.side]))}
    >
      <Suspense fallback={<OpenItemsListSkeleton />}>
        <OpenItemsData data={data} />
      </Suspense>
    </ListPage>
  );
}
