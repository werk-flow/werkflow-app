import { Plus, Stamp, Upload } from 'lucide-react';
import type { ComponentProps } from 'react';
import { ListContentFrame, ListPageFrame } from '@/components/shared/list-page-frame';
import { ListPagination, ListPaginationSkeleton } from '@/components/shared/list-pagination';
import { InlinePending } from '@/components/ui/inline-pending';
import { lastListPage } from '@/lib/ui/list-pagination';

export { ListPageRows } from '@/components/shared/list-page-frame';

const ACTION_ICONS = { plus: Plus, stamp: Stamp, upload: Upload };

export function ListPage({
  icon = 'plus',
  ...props
}: Omit<ComponentProps<typeof ListPageFrame>, 'icon'> & {
  /** What the primary action does: create a record, release invoices or upload files. */
  icon?: keyof typeof ACTION_ICONS;
}) {
  const Icon = ACTION_ICONS[icon];
  return <ListPageFrame {...props} icon={<Icon aria-hidden="true" />} />;
}

type Pagination = ComponentProps<typeof ListPagination> | { loading: true; total: number; pageSize?: number };

export function ListPagePager(pagination: Pagination) {
  // A stale URL must still let the reader return to the last available page.
  if (
    lastListPage(pagination.total, pagination.pageSize) > 1 ||
    ('page' in pagination && pagination.page > 1)
  ) {
    return (
      <div data-pattern-region="pagination">
        {'loading' in pagination ? <ListPaginationSkeleton paged /> : <ListPagination {...pagination} />}
      </div>
    );
  }
  return 'busy' in pagination ? (
    <InlinePending active={Boolean(pagination.busy)} keepSpace label="Liste wird geladen" />
  ) : null;
}

export function ListPageContent<Value extends string>({
  pagination,
  ...props
}: Omit<ComponentProps<typeof ListContentFrame<Value>>, 'pagination'> & { pagination?: Pagination }) {
  return <ListContentFrame {...props} pagination={pagination && <ListPagePager {...pagination} />} />;
}
