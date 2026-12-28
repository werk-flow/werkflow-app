'use client';

import { ANGEBOTE_CATALOGS } from '@/components/angebote/angebote-subpages';
import {
  CatalogPageSkeleton,
  CatalogPhoneSkeleton,
  type CatalogSkeletonProps,
  CATALOG_SKELETON_ROWS,
} from '@/components/angebote/catalog-skeleton';
import { ListTableFrame, SkeletonRows } from '@/components/ui/skeleton-table';
import { KIND_FILTER, TEXT_BLOCK_COLUMNS } from './textbausteine-columns';

const rows = (
  <>
    <CatalogPhoneSkeleton />
    <ListTableFrame columns={TEXT_BLOCK_COLUMNS}>
      <SkeletonRows columns={TEXT_BLOCK_COLUMNS} rows={CATALOG_SKELETON_ROWS} interactive />
    </ListTableFrame>
  </>
);

export function TextBlockPageSkeleton({ nav }: CatalogSkeletonProps) {
  return (
    <CatalogPageSkeleton
      copy={ANGEBOTE_CATALOGS.textBlocks}
      moreFilters={[KIND_FILTER]}
      rows={rows}
      nav={nav}
    />
  );
}
