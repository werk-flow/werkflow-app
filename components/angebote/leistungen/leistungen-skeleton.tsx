'use client';

import { ANGEBOTE_CATALOGS } from '@/components/angebote/angebote-subpages';
import {
  CatalogPageSkeleton,
  CatalogPhoneSkeleton,
  type CatalogSkeletonProps,
  CATALOG_SKELETON_ROWS,
} from '@/components/angebote/catalog-skeleton';
import { ListTableFrame, SkeletonRows } from '@/components/ui/skeleton-table';
import { LEISTUNG_COLUMNS } from './leistungen-columns';

const rows = (
  <>
    <CatalogPhoneSkeleton price />
    <ListTableFrame columns={LEISTUNG_COLUMNS}>
      <SkeletonRows columns={LEISTUNG_COLUMNS} rows={CATALOG_SKELETON_ROWS} interactive />
    </ListTableFrame>
  </>
);

export function LeistungenPageSkeleton({ nav }: CatalogSkeletonProps) {
  return <CatalogPageSkeleton copy={ANGEBOTE_CATALOGS.leistungen} rows={rows} nav={nav} />;
}
