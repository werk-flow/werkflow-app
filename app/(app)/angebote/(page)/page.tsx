import { redirect } from 'next/navigation';

import { ANGEBOTE_SUBPAGES } from '@/components/angebote/angebote-subpages';
import { OffersContent } from '@/components/angebote/offers-content';
import { OffersListSkeleton } from '@/components/angebote/offers-skeleton';
import { ListSubpage } from '@/components/shared/list-subpage';
import { PageActionUnavailable } from '@/components/shared/page-action';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { logError } from '@/lib/logging';
import { parseOfferListQuery } from '@/lib/offers/list-page';
import { readOfferPage } from '@/lib/offers/reads';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { resolvePageMembership } from '@/lib/org/page-context';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

async function OffersData({
  organizationId,
  searchParams,
}: {
  organizationId: string;
  searchParams: SearchParams;
}) {
  const query = parseOfferListQuery(await searchParams);
  const page = await readOfferPage(organizationId, query).catch((error: unknown) => {
    logError('angebote.read_failed', error);
    return null;
  });
  if (!page) {
    // The create dialog lives in OffersContent, so „Angebot anlegen“ hides with it.
    return (
      <>
        <PageActionUnavailable />
        <RegionLoadError title="Angebote konnten nicht geladen werden">
          Die Liste ist gerade nicht erreichbar. Versuche es in einem Moment erneut.
        </RegionLoadError>
      </>
    );
  }
  return <OffersContent {...page} query={query} />;
}

export default async function OffersPage({
  searchParams = Promise.resolve({}),
}: {
  searchParams?: SearchParams;
}) {
  const { membership } = await resolvePageMembership();
  // Offers are office records: a field worker never opens this page.
  if (!membership || !canDoOfficeWork(membership.role)) redirect('/dashboard');

  return (
    <ListSubpage copy={ANGEBOTE_SUBPAGES.offers} skeleton={<OffersListSkeleton />}>
      <OffersData organizationId={membership.orgId} searchParams={searchParams} />
    </ListSubpage>
  );
}
