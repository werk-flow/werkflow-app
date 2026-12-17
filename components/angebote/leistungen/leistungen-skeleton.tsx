'use client';

import { ANGEBOTE_SUBPAGES } from '@/components/angebote/angebote-subpages';
import { ListSubpageSkeleton } from '@/components/shared/list-subpage';
import { SearchableListSkeleton } from '@/components/shared/searchable-list-skeleton';
import { LEISTUNG_COLUMNS } from './leistungen-columns';

// Content-only skeletons: the Angebote layout keeps the h1 and the area nav
// on screen. Client module because the columns live in the client table.

export function LeistungenListSkeleton() {
  return <SearchableListSkeleton label="Leistungen werden geladen." columns={LEISTUNG_COLUMNS} />;
}

export function LeistungenPageSkeleton() {
  return (
    <ListSubpageSkeleton copy={ANGEBOTE_SUBPAGES.leistungen}>
      <LeistungenListSkeleton />
    </ListSubpageSkeleton>
  );
}
