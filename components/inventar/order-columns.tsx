import { Skeleton } from '@/components/ui/skeleton';
import { hiddenHeader, type SkeletonColumn } from '@/components/ui/skeleton-table';

// The columns of the orders list and of an order's lines, shared by the views
// and their skeletons, so a loading screen keeps the layout of the data.

/** The button that opens a row's preview stands only where the preview has room. */
export const PREVIEW_COLUMN_CLASS = 'max-2xl:hidden';

export const PURCHASE_ORDER_COLUMNS: readonly SkeletonColumn[] = [
  {
    id: 'order',
    header: 'Bestellung',
    className: 'min-w-40',
    skeleton: <Skeleton className="h-4 w-40 max-w-full" />,
  },
  {
    id: 'target',
    header: 'Für',
    className: 'min-w-40',
    skeleton: <Skeleton className="h-4 w-36 max-w-full" />,
  },
  {
    id: 'kommission',
    header: 'Kommission',
    className: 'min-w-32',
    skeleton: <Skeleton className="h-4 w-28 max-w-full" />,
  },
  {
    id: 'lines',
    header: 'Positionen',
    numeric: true,
    skeleton: <Skeleton className="ml-auto h-4 w-8" />,
  },
  { id: 'state', header: 'Status', skeleton: <Skeleton className="h-5 w-20" /> },
  { id: 'createdAt', header: 'Angelegt', skeleton: <Skeleton className="h-4 w-20" /> },
  {
    id: 'preview',
    header: hiddenHeader('Vorschau'),
    action: true,
    className: PREVIEW_COLUMN_CLASS,
    skeleton: null,
  },
];

/** Beside an open preview the number of lines stands below the order's title. */
export const ORDER_COLUMNS_BESIDE_PREVIEW = PURCHASE_ORDER_COLUMNS.filter(({ id }) => id !== 'lines');

// Position and the supplier's article number sit in the article cell, so the table fits a tablet beside the sidebar.
export const PURCHASE_ORDER_LINE_COLUMNS: readonly SkeletonColumn[] = [
  { id: 'article', header: 'Artikel', skeleton: <Skeleton className="h-4 w-48 max-w-full" /> },
  {
    id: 'quantity',
    header: 'Menge',
    numeric: true,
    skeleton: <Skeleton className="ml-auto h-4 w-16" />,
  },
  {
    id: 'base',
    header: 'In Basiseinheit',
    numeric: true,
    skeleton: <Skeleton className="ml-auto h-4 w-16" />,
  },
  {
    id: 'received',
    header: 'Geliefert',
    numeric: true,
    skeleton: <Skeleton className="ml-auto h-4 w-16" />,
  },
  {
    id: 'price',
    header: 'Netto-Preis',
    numeric: true,
    skeleton: <Skeleton className="ml-auto h-4 w-20" />,
  },
];
