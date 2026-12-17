'use client';

import { ANGEBOTE_SUBPAGES } from '@/components/angebote/angebote-subpages';
import { ListSubpageSkeleton } from '@/components/shared/list-subpage';
import { SearchableListSkeleton } from '@/components/shared/searchable-list-skeleton';
import { TEXT_BLOCK_COLUMNS } from './textbausteine-columns';

// Content-only skeletons: the Angebote layout keeps the h1 and the area nav
// on screen. Client module because the columns live in the client table.

export function TextBlockListSkeleton() {
  return (
    <SearchableListSkeleton
      label="Textbausteine werden geladen."
      columns={TEXT_BLOCK_COLUMNS}
      filters={['view', 'kind']}
    />
  );
}

export function TextBlockPageSkeleton() {
  return (
    <ListSubpageSkeleton copy={ANGEBOTE_SUBPAGES.textBlocks}>
      <TextBlockListSkeleton />
    </ListSubpageSkeleton>
  );
}
