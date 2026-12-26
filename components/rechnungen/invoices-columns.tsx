import type { ComponentProps, ReactElement } from 'react';
import { ListContentFrame, ListPageRows } from '@/components/shared/list-page-frame';
import { ListResultSkeleton } from '@/components/shared/list-result-frame';
import { INVOICE_STATUS_LABELS, type InvoiceListFilter } from '@/lib/invoices/types';
import { Skeleton } from '@/components/ui/skeleton';
import { ColumnsTableHeader, SkeletonRows, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { Table, TableBody } from '@/components/ui/table';

// Its own module, so the skeleton carries the columns and not the table's row code.
export const INVOICE_COLUMNS: readonly SkeletonColumn[] = [
  {
    id: 'number',
    header: 'Rechnungsnummer',
    className: 'w-48',
    skeleton: <Skeleton className="h-4 w-24" />,
  },
  { id: 'client', header: 'Kunde', skeleton: <Skeleton className="h-4 w-2/3" /> },
  { id: 'status', header: 'Status', className: 'w-36', skeleton: <Skeleton className="h-5 w-16" /> },
  {
    id: 'gross',
    header: 'Brutto',
    className: 'w-40',
    numeric: true,
    skeleton: <Skeleton className="ml-auto h-4 w-20" />,
  },
  { id: 'updated', header: 'Geändert', className: 'w-28', skeleton: <Skeleton className="h-4 w-20" /> },
];

export const INVOICE_PRIMARY = { label: 'Rechnung erstellen', docked: true };
export type InvoiceTab = InvoiceListFilter | 'alle';
type Content = ComponentProps<typeof ListContentFrame<InvoiceTab>>;

export function InvoiceResults({
  waitingCount = 0,
  figures,
  tabs,
  search,
  ...content
}: Pick<Content, 'results' | 'resetKey' | 'pagination'> & {
  figures?: ReactElement | null;
  waitingCount?: number;
  tabs: { loading: true } | { value: InvoiceTab; onChange: (value: InvoiceTab) => void };
  search: { loading: true } | { value: string; onChange: (value: string) => void };
}) {
  return (
    <ListContentFrame<InvoiceTab>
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
      {...(figures && { figures })}
      {...content}
    />
  );
}

/** Most lists have no invoice waiting for release, so the admin's line about them has no placeholder. */
export function InvoicesListSkeleton() {
  const rows = (
    <div role="status" aria-label="Rechnungen werden geladen">
      <ListPageRows composed>
        {Array.from({ length: 8 }, (_, index) => (
          <ListResultSkeleton
            key={index}
            status={<span className="h-5 w-16" />}
            meta={<span className="h-4" />}
          />
        ))}
      </ListPageRows>
      <div className="hidden md:block">
        <Table list>
          <ColumnsTableHeader columns={INVOICE_COLUMNS} />
          <TableBody>
            <SkeletonRows columns={INVOICE_COLUMNS} interactive />
          </TableBody>
        </Table>
      </div>
    </div>
  );
  return (
    <InvoiceResults
      tabs={{ loading: true }}
      search={{ loading: true }}
      results={{ kind: 'loading', skeleton: rows }}
    />
  );
}
