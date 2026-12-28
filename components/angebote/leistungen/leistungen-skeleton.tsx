'use client';

import type { ReactElement } from 'react';

import { ANGEBOTE_CATALOGS } from '@/components/angebote/angebote-subpages';
import { CatalogPageSkeleton } from '@/components/angebote/catalog-skeleton';
import { ListPageRows } from '@/components/shared/list-page-frame';
import { ListResultSkeleton } from '@/components/shared/list-result-frame';
import { ListTableFrame, SkeletonRows } from '@/components/ui/skeleton-table';
import { LEISTUNG_COLUMNS } from './leistungen-columns';

const ROWS = 5;

const rows = (
  <>
    <ListPageRows composed>
      {Array.from({ length: ROWS }, (_, index) => (
        <ListResultSkeleton
          key={index}
          subtitle=" "
          // Under the name: number, kind and tax, then the price.
          meta={<p className="text-sm">{'\u00a0'}</p>}
          actions
        />
      ))}
    </ListPageRows>
    <ListTableFrame columns={LEISTUNG_COLUMNS}>
      <SkeletonRows columns={LEISTUNG_COLUMNS} rows={ROWS} interactive />
    </ListTableFrame>
  </>
);

export function LeistungenPageSkeleton({ nav }: { nav?: ReactElement }) {
  return <CatalogPageSkeleton copy={ANGEBOTE_CATALOGS.leistungen} rows={rows} nav={nav} />;
}
