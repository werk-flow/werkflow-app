'use client';

import { Archive } from 'lucide-react';
import type { ComponentProps, ReactElement } from 'react';

import { ListFiltersSkeleton, ListFilterSheetSkeleton } from '@/components/shared/list-filter-buttons';
import { ListContentFrame, ListPageSkeleton } from '@/components/shared/list-page-frame';
import { ListPreviewSkeleton } from '@/components/shared/list-result-frame';
import { AngeboteNav } from './angebote-nav';
import type { CatalogCopy } from './angebote-subpages';
import { CatalogIntro } from './catalog-intro';

// What a catalog's page and its skeleton share, without the rows', the dialogs' and the pickers' code.

export type CatalogSkeletonProps = Pick<ComponentProps<typeof ListPageSkeleton>, 'nav'>;

export const ARCHIVE_FILTER = { label: 'Ansicht', icon: Archive } as const;

/** A catalog's tools and rows while they load, in the places the loaded ones take. */
function CatalogContentSkeleton({ copy, rows }: { copy: CatalogCopy; rows: ReactElement }) {
  const filters = [{ ...ARCHIVE_FILTER, value: copy.views.aktiv }];
  return (
    <ListContentFrame
      search={{ ...copy.search, loading: true }}
      phoneFilter={<ListFilterSheetSkeleton />}
      filters={<ListFiltersSkeleton filters={filters} />}
      results={{ kind: 'loading', skeleton: rows }}
      detail={<ListPreviewSkeleton />}
    />
  );
}

/** The whole page. While the organization switches, `nav` holds the strip without its links. */
export function CatalogPageSkeleton({
  copy,
  rows,
  nav = <AngeboteNav />,
}: {
  copy: CatalogCopy;
  rows: ReactElement;
  nav?: CatalogSkeletonProps['nav'];
}) {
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
      <CatalogContentSkeleton copy={copy} rows={rows} />
    </ListPageSkeleton>
  );
}
