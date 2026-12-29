'use client';

import { Archive, type LucideIcon } from 'lucide-react';
import type { ComponentProps, ReactElement } from 'react';

import { ListFiltersSkeleton, ListFilterSheetSkeleton } from '@/components/shared/list-filter-buttons';
import { ListContentFrame, ListPageRows, ListPageSkeleton } from '@/components/shared/list-page-frame';
import { ListPreviewSkeleton, ListResultSkeleton } from '@/components/shared/list-result-frame';
import { AngeboteNav } from './angebote-nav';
import { UNFILTERED, type CatalogCopy } from './angebote-subpages';
import { CatalogIntro } from './catalog-intro';

// What a catalog's page and its skeleton share, without the rows', the dialogs' and the pickers' code.

export type CatalogSkeletonProps = Pick<ComponentProps<typeof ListPageSkeleton>, 'nav'>;

export const ARCHIVE_FILTER = { label: 'Ansicht', icon: Archive } as const;

export const CATALOG_SKELETON_ROWS = 5;

/** Three lines below the name for packages and text blocks. Services have a separate price line. */
export function CatalogPhoneSkeleton({ price = false }: { price?: boolean }) {
  return (
    <ListPageRows composed>
      {Array.from({ length: CATALOG_SKELETON_ROWS }, (_, index) => (
        <ListResultSkeleton
          key={index}
          subtitle=" "
          meta={
            price ? (
              <p className="text-sm">{'\u00a0'}</p>
            ) : (
              <p>
                {'\u00a0'}
                <br />
                {'\u00a0'}
              </p>
            )
          }
          actions
        />
      ))}
    </ListPageRows>
  );
}

/** The whole page. While the organization switches, `nav` holds the strip without its links. */
export function CatalogPageSkeleton({
  copy,
  rows,
  moreFilters = [],
  nav = <AngeboteNav />,
}: {
  copy: CatalogCopy;
  rows: ReactElement;
  moreFilters?: readonly { label: string; icon: LucideIcon }[];
  nav?: CatalogSkeletonProps['nav'];
}) {
  const filters = [
    { ...ARCHIVE_FILTER, value: copy.views.aktiv },
    ...moreFilters.map((filter) => ({ ...filter, value: UNFILTERED })),
  ];
  return (
    <ListPageSkeleton
      title={copy.title}
      nav={nav}
      summary={null}
      phoneSummary={null}
      phoneRefresh={{ label: copy.search.refresh }}
      primary={copy.primary}
    >
      <CatalogIntro>{copy.description}</CatalogIntro>
      <ListContentFrame
        search={{ ...copy.search, loading: true }}
        phoneFilter={<ListFilterSheetSkeleton />}
        filters={<ListFiltersSkeleton filters={filters} />}
        results={{ kind: 'loading', skeleton: rows }}
        detail={<ListPreviewSkeleton />}
      />
    </ListPageSkeleton>
  );
}
