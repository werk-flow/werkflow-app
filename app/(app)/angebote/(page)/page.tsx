import { Suspense } from 'react';
import { redirect } from 'next/navigation';

import { AngeboteNav } from '@/components/angebote/angebote-nav';
import { OFFER_LIST } from '@/components/angebote/angebote-subpages';
import { OffersContent } from '@/components/angebote/offers-content';
import { OffersContentSkeleton } from '@/components/angebote/offer-list-skeleton';
import { ListPage } from '@/components/shared/list-page';
import { logError } from '@/lib/logging';
import { parseOfferListQuery } from '@/lib/offers/list-page';
import { readOfferPage } from '@/lib/offers/reads';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { resolvePageMembership } from '@/lib/org/page-context';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** The one read behind the heading's count and the list; `page` is null when it failed. */
async function readOffers(organizationId: string, searchParams: SearchParams) {
  const query = parseOfferListQuery(await searchParams);
  const page = await readOfferPage(organizationId, query).catch((error: unknown) => {
    logError('angebote.read_failed', error);
    return null;
  });
  return { query, page };
}

type Offers = ReturnType<typeof readOffers>;

/** A phone leaves the customer to the filter chip below: a long name would wrap over several lines. */
async function OffersCount({ offers, phone = false }: { offers: Offers; phone?: boolean }) {
  const { page, query } = await offers;
  if (!page) return null;
  return (
    <>
      {page.total} {page.total === 1 ? 'Angebot' : 'Angebote'}
      {!phone && query.clientId && ` von ${page.entries[0]?.clientName ?? 'diesem Kunden'}`}
    </>
  );
}

async function OffersData({ offers }: { offers: Offers }) {
  const { page, query } = await offers;
  return <OffersContent page={page} query={query} />;
}

export default async function OffersPage({
  searchParams = Promise.resolve({}),
}: {
  searchParams?: SearchParams;
}) {
  const { membership } = await resolvePageMembership();
  // Offers are office records: a field worker never opens this page.
  if (!membership || !canDoOfficeWork(membership.role)) redirect('/dashboard');

  const offers = readOffers(membership.orgId, searchParams);
  return (
    <ListPage
      title={OFFER_LIST.title}
      nav={<AngeboteNav />}
      summary={<OffersCount offers={offers} />}
      phoneSummary={<OffersCount offers={offers} phone />}
      phoneRefresh={{ label: OFFER_LIST.search.refresh }}
      primary={{ kind: 'create', ...OFFER_LIST.primary }}
    >
      <Suspense fallback={<OffersContentSkeleton />}>
        <OffersData offers={offers} />
      </Suspense>
    </ListPage>
  );
}
