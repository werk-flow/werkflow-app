'use client';

import { ListPageSkeleton } from '@/components/shared/list-page-frame';
import { OPEN_ITEMS_HEAD } from './invoice-area';
import { OpenItemsListSkeleton } from './open-items-parts';

export function OpenItemsPageSkeleton() {
  return (
    <ListPageSkeleton
      title={OPEN_ITEMS_HEAD.title}
      nav={OPEN_ITEMS_HEAD.nav}
      phoneRefresh={OPEN_ITEMS_HEAD.phoneRefresh}
      summary={null}
    >
      <OpenItemsListSkeleton />
    </ListPageSkeleton>
  );
}
