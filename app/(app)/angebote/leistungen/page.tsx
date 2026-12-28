import { redirect } from 'next/navigation';

import { Suspense } from 'react';
import { LeistungenContent } from '@/components/angebote/leistungen/leistungen-content';
import { LeistungenPageSkeleton } from '@/components/angebote/leistungen/leistungen-skeleton';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { logError } from '@/lib/logging';
import { parseLeistungListQuery } from '@/lib/price-catalog/list-page';
import { readLeistungPage } from '@/lib/price-catalog/reads';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { resolvePageMembership } from '@/lib/org/page-context';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

async function LeistungenData({
  organizationId,
  searchParams,
}: {
  organizationId: string;
  searchParams: SearchParams;
}) {
  const query = parseLeistungListQuery(await searchParams);
  const page = await readLeistungPage(organizationId, query, getBusinessTodayIso()).catch(
    (error: unknown) => {
      logError('angebote.leistungen.read_failed', error);
      return null;
    },
  );
  return <LeistungenContent key={organizationId} page={page} query={query} />;
}

export default async function LeistungenPage({
  searchParams = Promise.resolve({}),
}: {
  searchParams?: SearchParams;
}) {
  const { membership } = await resolvePageMembership();
  // Prices and cost rates are office facts: a field worker never opens this page.
  if (!membership || !canDoOfficeWork(membership.role)) redirect('/dashboard');

  return (
    <Suspense fallback={<LeistungenPageSkeleton />}>
      <LeistungenData organizationId={membership.orgId} searchParams={searchParams} />
    </Suspense>
  );
}
