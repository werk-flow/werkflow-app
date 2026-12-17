import type { ReactNode } from 'react';

/**
 * The block above the customer list: the view and the count, then the search with the refresh. The
 * list and its skeleton fill the same slots. On a phone the search takes its own line.
 */
export function ClientsListBar({
  view,
  count,
  search,
}: {
  view: ReactNode;
  count: ReactNode;
  search: ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        {view}
        {count}
      </div>
      <div className="flex min-w-0 flex-1 basis-full items-center justify-end gap-2 sm:basis-auto">
        {search}
      </div>
    </div>
  );
}
