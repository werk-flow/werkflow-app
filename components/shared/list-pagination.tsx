'use client';

import { Button } from '@/components/ui/button';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { InlinePending } from '@/components/ui/inline-pending';
import type { RegionState } from '@/components/shared/section';
import { skeletonProps } from '@/components/ui/skeleton';
import { LIST_PAGE_SIZE, lastListPage } from '@/lib/ui/list-pagination';

const PAGE_GONE = 'Seite nicht mehr vorhanden';
const ROW_CLASS = 'mt-3 flex flex-wrap items-center justify-between gap-2 text-sm';

/** The count below a list that still loads; one page needs no page buttons. */
export function ListPaginationSkeleton({ paged = false }: { paged?: boolean }) {
  return (
    <div className={ROW_CLASS}>
      <span {...skeletonProps()}>
        <span className="invisible">1–10 von 10</span>
      </span>
      {paged && (
        <div className="flex flex-wrap items-center gap-2">
          <ButtonSkeleton variant="outline" size="sm">
            Zurück
          </ButtonSkeleton>
          <span {...skeletonProps()}>
            <span className="invisible">Seite 1 von 2</span>
          </span>
          <ButtonSkeleton variant="outline" size="sm">
            Weiter
          </ButtonSkeleton>
        </div>
      )}
    </div>
  );
}

// A filtered, single-page list puts this beside its unfiltered total in ListPage.summary.
export function ListRange({
  total,
  page = 1,
  pageSize = LIST_PAGE_SIZE,
}: {
  total: number;
  page?: number;
  pageSize?: number;
}) {
  return listRange(total, page, pageSize);
}

function listRange(total: number, page: number, pageSize: number) {
  const offset = (page - 1) * pageSize;
  return (
    <span className="text-muted-foreground" role="status" aria-label="Eintragsanzahl">
      {offset >= total ? '0' : `${offset + 1}–${Math.min(offset + pageSize, total)}`} von {total}
    </span>
  );
}

/**
 * The results of a page past the end, as after rows left the list elsewhere: the list still has rows, so
 * neither its empty state nor a failure is true. Give the pager no page beside it; the button leads out.
 */
export function pagePastTheEnd(onFirstPage: () => void): RegionState {
  return {
    kind: 'empty',
    empty: {
      title: PAGE_GONE,
      reason: 'Die Liste hat inzwischen weniger Seiten.',
      onReset: onFirstPage,
      resetLabel: 'Zur ersten Seite',
    },
  };
}

export function ListPagination({
  page,
  total,
  pageSize = LIST_PAGE_SIZE,
  onPageChange,
  busy = false,
  label,
}: {
  page: number;
  total: number;
  pageSize?: number;
  onPageChange: (page: number) => void;
  busy?: boolean;
  label: string;
}) {
  const lastPage = lastListPage(total, pageSize);
  // An empty list shows its EmptyState only, and one page needs no page buttons.
  if (total === 0 && page <= 1) return null;
  const paged = lastPage > 1 || page > 1;
  return (
    <nav aria-label={label} className={ROW_CLASS}>
      <div className="flex flex-wrap items-center gap-2">
        {listRange(total, page, pageSize)}
        <InlinePending active={busy} label="Liste wird geladen" />
      </div>
      {paged ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={busy || page <= 1}
            onClick={() => onPageChange(page - 1)}
          >
            Zurück
          </Button>
          <span className="tabular-nums">
            {page > lastPage ? PAGE_GONE : `Seite ${page} von ${lastPage}`}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={busy || page >= lastPage}
            onClick={() => onPageChange(page + 1)}
          >
            Weiter
          </Button>
        </div>
      ) : null}
    </nav>
  );
}
