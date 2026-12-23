import type { ComponentProps } from 'react';
import { ListPageContent } from '@/components/shared/list-page';
import { INVOICE_STATUS_LABELS, type InvoiceListFilter } from '@/lib/invoices/types';
import { Skeleton } from '@/components/ui/skeleton';
import type { SkeletonColumn } from '@/components/ui/skeleton-table';

// Its own module, so the skeleton carries the columns and not the table's row code.
export const INVOICE_COLUMNS: readonly SkeletonColumn[] = [
  {
    id: 'number',
    header: 'Rechnungsnummer',
    className: 'w-[170px]',
    skeleton: <Skeleton className="h-4 w-24" />,
  },
  { id: 'client', header: 'Kunde', skeleton: <Skeleton className="h-4 w-2/3" /> },
  { id: 'status', header: 'Status', className: 'w-[130px]', skeleton: <Skeleton className="h-5 w-16" /> },
  {
    id: 'gross',
    header: 'Brutto',
    className: 'w-[140px]',
    numeric: true,
    skeleton: <Skeleton className="ml-auto h-4 w-20" />,
  },
  { id: 'updated', header: 'Geändert', className: 'w-[120px]', skeleton: <Skeleton className="h-4 w-20" /> },
];

export const INVOICE_PRIMARY = { label: 'Rechnung erstellen', docked: true };
export type InvoiceTab = InvoiceListFilter | 'alle';
type Content = ComponentProps<typeof ListPageContent<InvoiceTab>>;

export function InvoiceResults({
  waitingCount = 0,
  tabs,
  search,
  ...content
}: Pick<Content, 'figures' | 'results' | 'pagination'> & {
  waitingCount?: number;
  tabs: { loading: true } | { value: InvoiceTab; onChange: (value: InvoiceTab) => void };
  search: { loading: true } | { value: string; onChange: (value: string) => void };
}) {
  return (
    <ListPageContent<InvoiceTab>
      tabs={{
        label: 'Rechnungsstatus',
        items: [
          { value: 'alle', label: 'Alle' },
          { value: 'entwurf', label: INVOICE_STATUS_LABELS.entwurf },
          {
            value: 'zur_freigabe',
            label: INVOICE_STATUS_LABELS.zur_freigabe,
            ...(waitingCount > 0 && { count: waitingCount }),
          },
          { value: 'ausgestellt', label: INVOICE_STATUS_LABELS.ausgestellt },
          { value: 'storniert', label: INVOICE_STATUS_LABELS.storniert },
        ],
        ...tabs,
      }}
      search={{
        label: 'Rechnungen durchsuchen',
        placeholder: 'Nummer, Kunde…',
        refresh: 'Liste aktualisieren',
        ...search,
      }}
      {...content}
    />
  );
}
