'use client';

import type { ComponentProps } from 'react';

import { CLIENT_FILTER_BUTTON } from '@/components/shared/client-filter-button';
import { ListFilterSheetSkeleton, ListFiltersSkeleton } from '@/components/shared/list-filter-buttons';
import { ListContentFrame, ListPageRows, ListPageSkeleton } from '@/components/shared/list-page-frame';
import { PageActionLoading } from '@/components/shared/page-action';
import { ListPreviewSkeleton, ListResultSkeleton } from '@/components/shared/list-result-frame';
import { ListTableFrame, SkeletonRows } from '@/components/ui/skeleton-table';
import { AngeboteNav } from './angebote-nav';
import { OFFER_LIST, UNFILTERED } from './angebote-subpages';
import { OFFER_COLUMNS, OFFER_STATUS_FILTER } from './offers-columns';
import { OfferStatusBadge } from './offers-list';

const ROWS = 5;

/** The list's tools and rows while they load, in the places the loaded ones take. */
function OffersContentSkeleton() {
  const filters = [{ ...OFFER_STATUS_FILTER, value: UNFILTERED }, CLIENT_FILTER_BUTTON];
  return (
    <ListContentFrame
      search={{ ...OFFER_LIST.search, loading: true }}
      phoneFilter={<ListFilterSheetSkeleton />}
      filters={<ListFiltersSkeleton filters={filters} />}
      results={{
        kind: 'loading',
        skeleton: (
          <>
            <ListPageRows composed>
              {Array.from({ length: ROWS }, (_, index) => (
                <ListResultSkeleton
                  key={index}
                  status={<OfferStatusBadge status="gesendet" validUntil="9999-12-31" />}
                  subtitle=" "
                  // A plain space collapses, and the line would have no height.
                  meta={'\u00a0'}
                />
              ))}
            </ListPageRows>
            <ListTableFrame columns={OFFER_COLUMNS}>
              <SkeletonRows columns={OFFER_COLUMNS} rows={ROWS} interactive />
            </ListTableFrame>
          </>
        ),
      }}
      detail={<ListPreviewSkeleton />}
    />
  );
}

/** The open page's list while its read runs: „Angebot anlegen“ is busy, since its dialog opens in the list. */
export function OffersContentLoading() {
  return (
    <>
      <PageActionLoading />
      <OffersContentSkeleton />
    </>
  );
}

/** The whole page. While the organization switches, `nav` holds the strip without its links. */
export function OffersPageSkeleton({
  nav = <AngeboteNav />,
}: Pick<ComponentProps<typeof ListPageSkeleton>, 'nav'>) {
  return (
    <ListPageSkeleton
      title={OFFER_LIST.title}
      nav={nav}
      summary={null}
      phoneSummary={null}
      phoneRefresh={{ label: OFFER_LIST.search.refresh }}
      primary={OFFER_LIST.primary}
    >
      <OffersContentSkeleton />
    </ListPageSkeleton>
  );
}
