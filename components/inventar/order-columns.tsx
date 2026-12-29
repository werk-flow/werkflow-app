import { Skeleton } from '@/components/ui/skeleton';
import type { SkeletonColumn } from '@/components/ui/skeleton-table';

// Size every header so the fixed table scrolls before the longest status or the date can spill.

export const PURCHASE_ORDER_COLUMNS: readonly SkeletonColumn[] = [
  {
    id: 'order',
    header: 'Bestellung',
    className: 'sticky left-0 w-56 bg-background',
    skeleton: (
      <div className="space-y-1">
        <Skeleton className="h-4 w-40 max-w-full" />
        <Skeleton className="hidden h-4 w-16 2xl:block" />
      </div>
    ),
  },
  { id: 'target', header: 'Für', className: 'w-28', skeleton: <Skeleton className="h-4 w-20" /> },
  { id: 'kommission', header: 'Kommission', className: 'w-28', skeleton: <Skeleton className="h-4 w-20" /> },
  {
    id: 'lines',
    header: 'Positionen',
    numeric: true,
    className: 'w-24',
    skeleton: <Skeleton className="ml-auto h-4 w-8" />,
  },
  { id: 'state', header: 'Status', className: 'w-42', skeleton: <Skeleton className="h-5.5 w-21" /> },
  { id: 'createdAt', header: 'Angelegt', className: 'w-28', skeleton: <Skeleton className="h-4 w-20" /> },
];

// Position and the supplier's article number sit in the article cell, so the table fits a tablet beside the sidebar.
export const ORDER_LINE_HEADERS = ['Artikel', 'Menge', 'Geliefert', 'Netto-Preis'];
export const ORDER_LINES_LABEL = 'Positionen';
