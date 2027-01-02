import { CircleDashed } from 'lucide-react';
import type { ComponentProps, ReactElement } from 'react';
import { CLIENT_FILTER_BUTTON } from '@/components/shared/client-filter-button';
import { ListFiltersSkeleton, ListFilterSheetSkeleton } from '@/components/shared/list-filter-buttons';
import { ListContentFrame, ListPageRows } from '@/components/shared/list-page-frame';
import { ListPreviewSkeleton, ListResultSkeleton } from '@/components/shared/list-result-frame';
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
export const INVOICE_REFRESH = { label: 'Liste aktualisieren' };

export const INVOICE_STATUS_BUTTON = { label: 'Status', icon: CircleDashed, value: 'Alle' };

type Content = ComponentProps<typeof ListContentFrame>;

export function InvoiceResults({
  figures,
  search,
  detail,
  ...content
}: Pick<Content, 'results' | 'resetKey' | 'pagination' | 'phoneFilter' | 'filters' | 'chips'> & {
  figures?: ReactElement | null;
  detail?: ReactElement | undefined;
  search: { loading: true } | { value: string; onChange: (value: string) => void };
}) {
  return (
    <ListContentFrame
      search={{
        label: 'Rechnungen durchsuchen',
        placeholder: 'Nummer, Kunde…',
        refresh: INVOICE_REFRESH.label,
        ...search,
      }}
      {...(figures && { figures })}
      {...(detail && { detail })}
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
      phoneFilter={<ListFilterSheetSkeleton />}
      filters={<ListFiltersSkeleton filters={[INVOICE_STATUS_BUTTON, CLIENT_FILTER_BUTTON]} />}
      search={{ loading: true }}
      results={{ kind: 'loading', skeleton: rows }}
      detail={<ListPreviewSkeleton />}
    />
  );
}
