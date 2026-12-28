'use client';

import { ANGEBOTE_CATALOGS } from '@/components/angebote/angebote-subpages';
import {
  CatalogPageSkeleton,
  CatalogPhoneSkeleton,
  type CatalogSkeletonProps,
  CATALOG_SKELETON_ROWS,
} from '@/components/angebote/catalog-skeleton';
import { ListTableFrame, SkeletonRows } from '@/components/ui/skeleton-table';
import { PACKAGE_COLUMNS } from './leistungspakete-columns';

const rows = (
  <>
    <CatalogPhoneSkeleton />
    <ListTableFrame columns={PACKAGE_COLUMNS}>
      <SkeletonRows columns={PACKAGE_COLUMNS} rows={CATALOG_SKELETON_ROWS} interactive />
    </ListTableFrame>
  </>
);

export function PackagePageSkeleton({ nav }: CatalogSkeletonProps) {
  return <CatalogPageSkeleton copy={ANGEBOTE_CATALOGS.packages} rows={rows} nav={nav} />;
}
