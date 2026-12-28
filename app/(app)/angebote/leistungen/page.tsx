import { redirect } from 'next/navigation';

import { LeistungenContent } from '@/components/angebote/leistungen/leistungen-content';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { logError } from '@/lib/logging';
import { parseLeistungListQuery } from '@/lib/price-catalog/list-page';
import { readLeistungPage } from '@/lib/price-catalog/reads';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { resolvePageMembership } from '@/lib/org/page-context';

export default async function LeistungenPage({
  searchParams = Promise.resolve({}),
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { membership } = await resolvePageMembership();
  if (!membership || !canDoOfficeWork(membership.role)) redirect('/dashboard');
  const organizationId = membership.orgId;
  const query = parseLeistungListQuery(await searchParams);
  const page = await readLeistungPage(organizationId, query, getBusinessTodayIso()).catch(
    (error: unknown) => {
      logError('angebote.leistungen.read_failed', error);
      return null;
    },
  );
  return <LeistungenContent key={organizationId} page={page} query={query} />;
}
