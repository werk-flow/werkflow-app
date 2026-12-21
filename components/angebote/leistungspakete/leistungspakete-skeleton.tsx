'use client';

import { ANGEBOTE_SUBPAGES } from '@/components/angebote/angebote-subpages';
import { ListSubpageSkeleton } from '@/components/shared/list-subpage';
import { SearchableListSkeleton } from '@/components/shared/searchable-list-skeleton';
import { PACKAGE_COLUMNS } from './leistungspakete-columns';

// Content-only skeletons: the Angebote layout keeps the h1 and the area nav
// on screen. Client module because the columns live in the client table.

export function PackageListSkeleton() {
  return <SearchableListSkeleton label="Leistungspakete werden geladen." columns={PACKAGE_COLUMNS} />;
}

export function PackagePageSkeleton() {
  return (
    <ListSubpageSkeleton copy={ANGEBOTE_SUBPAGES.packages}>
      <PackageListSkeleton />
    </ListSubpageSkeleton>
  );
}
