import { Skeleton } from '@/components/ui/skeleton';
import type { SkeletonColumn } from '@/components/ui/skeleton-table';

// The columns of the orders list and of an order's lines, shared by the views
// and their skeletons, so a loading screen keeps the layout of the data.

export const PURCHASE_ORDER_COLUMNS: readonly SkeletonColumn[] = [
  {
    id: 'order',
    header: 'Bestellung',
    className: 'sticky left-0 min-w-56 bg-background',
    skeleton: (
      <div className="space-y-1">
        <Skeleton className="h-4 w-40 max-w-full" />
        <Skeleton className="hidden h-4 w-16 2xl:block" />
      </div>
    ),
  },
  { id: 'target', header: 'Für', className: 'min-w-32', skeleton: <Skeleton className="h-4 w-36" /> },
  { id: 'kommission', header: 'Kommission', skeleton: <Skeleton className="h-4 w-28" /> },
  {
    id: 'lines',
    header: 'Positionen',
    numeric: true,
    skeleton: <Skeleton className="ml-auto h-4 w-8" />,
  },
  { id: 'state', header: 'Status', skeleton: <Skeleton className="h-5 w-20" /> },
  { id: 'createdAt', header: 'Angelegt', skeleton: <Skeleton className="h-4 w-20" /> },
];

// Position and the supplier's article number sit in the article cell, so the table fits a tablet beside the sidebar.
export const ORDER_LINE_HEADERS = ['Artikel', 'Menge', 'Geliefert', 'Netto-Preis'];
export const ORDER_LINES_LABEL = 'Positionen';
