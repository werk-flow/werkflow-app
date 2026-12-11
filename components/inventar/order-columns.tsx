import { Skeleton } from '@/components/ui/skeleton';
import type { SkeletonColumn } from '@/components/ui/skeleton-table';

// The columns of the orders list and of an order's lines, shared by the views
// and their skeletons, so a loading screen keeps the layout of the data.

export const PURCHASE_ORDER_COLUMNS: readonly SkeletonColumn[] = [
  { id: 'order', header: 'Bestellung', skeleton: <Skeleton className="h-4 w-40 max-w-full" /> },
  { id: 'target', header: 'Für', skeleton: <Skeleton className="h-4 w-36" /> },
  { id: 'kommission', header: 'Kommission', skeleton: <Skeleton className="h-4 w-28" /> },
  {
    id: 'lines',
    header: 'Positionen',
    className: 'text-right',
    skeleton: <Skeleton className="ml-auto h-4 w-8" />,
  },
  { id: 'state', header: 'Status', skeleton: <Skeleton className="h-5 w-20" /> },
  { id: 'createdAt', header: 'Angelegt', skeleton: <Skeleton className="h-4 w-20" /> },
];

// Position and the supplier's article number sit in the article cell, so the table fits a tablet beside the sidebar.
export const PURCHASE_ORDER_LINE_COLUMNS: readonly SkeletonColumn[] = [
  { id: 'article', header: 'Artikel', skeleton: <Skeleton className="h-4 w-48 max-w-full" /> },
  {
    id: 'quantity',
    header: 'Menge',
    className: 'text-right',
    skeleton: <Skeleton className="ml-auto h-4 w-16" />,
  },
  {
    id: 'base',
    header: 'In Basiseinheit',
    className: 'text-right',
    skeleton: <Skeleton className="ml-auto h-4 w-16" />,
  },
  {
    id: 'received',
    header: 'Geliefert',
    className: 'text-right',
    skeleton: <Skeleton className="ml-auto h-4 w-16" />,
  },
  {
    id: 'price',
    header: 'Netto-Preis',
    className: 'text-right',
    skeleton: <Skeleton className="ml-auto h-4 w-20" />,
  },
];
