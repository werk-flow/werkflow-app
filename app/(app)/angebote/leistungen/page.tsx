import { redirect } from 'next/navigation';

import { ANGEBOTE_SUBPAGES } from '@/components/angebote/angebote-subpages';
import { LeistungenContent } from '@/components/angebote/leistungen/leistungen-content';
import { LeistungenListSkeleton } from '@/components/angebote/leistungen/leistungen-skeleton';
import { ListSubpage } from '@/components/shared/list-subpage';
import { PageActionUnavailable } from '@/components/shared/page-action';
import { RegionLoadError } from '@/components/shared/region-load-error';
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
  if (!page) {
    // The create dialog lives in LeistungenContent, so „Leistung anlegen“ hides with it.
    return (
      <>
        <PageActionUnavailable />
        <RegionLoadError title="Leistungen konnten nicht geladen werden">
          Die Liste ist gerade nicht erreichbar. Versuche es in einem Moment erneut.
        </RegionLoadError>
      </>
    );
  }
  return <LeistungenContent {...page} query={query} />;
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
    <ListSubpage copy={ANGEBOTE_SUBPAGES.leistungen} skeleton={<LeistungenListSkeleton />}>
      <LeistungenData organizationId={membership.orgId} searchParams={searchParams} />
    </ListSubpage>
  );
}
