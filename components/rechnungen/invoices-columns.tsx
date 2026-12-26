import { CircleDashed } from 'lucide-react';
import { ListFilterChips, ListFilters, ListFilterSheet } from '@/components/shared/list-filters';
import { Field } from '@/components/ui/field';
import { RadioGroup } from '@/components/ui/radio-group';
import type { ComponentProps, ReactElement } from 'react';
import { ListContentFrame, ListPageRows } from '@/components/shared/list-page-frame';
import { ListResultSkeleton } from '@/components/shared/list-result-frame';
import { invoiceListFilterSchema, INVOICE_STATUS_LABELS, type InvoiceListFilter } from '@/lib/invoices/types';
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

type Status = InvoiceListFilter | 'alle';
type Content = ComponentProps<typeof ListContentFrame>;

export function InvoiceResults({
  figures,
  controls,
  ...content
}: Pick<Content, 'results' | 'resetKey' | 'pagination'> & {
  figures?: ReactElement | null;
  controls:
    | { loading: true }
    | {
        loading?: false;
        waitingCount: number;
        status: InvoiceListFilter | null;
        onStatusChange: (value: Status) => void;
        search: string;
        onSearchChange: (value: string) => void;
      };
}) {
  const status = controls.loading ? null : controls.status;
  const filters: ComponentProps<typeof ListFilters>['filters'] = [
    {
      label: 'Status',
      icon: CircleDashed,
      value: status ? INVOICE_STATUS_LABELS[status] : 'Alle',
      fields: (id) =>
        !controls.loading && (
          <Field label={<span className="md:sr-only">Status</span>} htmlFor={id} className="md:gap-0">
            <RadioGroup<Status>
              options={[
                { value: 'alle', label: 'Alle' },
                ...invoiceListFilterSchema.options.map((value) => ({
                  value,
                  label:
                    value === 'zur_freigabe' && controls.waitingCount > 0
                      ? `${INVOICE_STATUS_LABELS[value]} (${controls.waitingCount})`
                      : INVOICE_STATUS_LABELS[value],
                })),
              ]}
              value={status ?? 'alle'}
              onChange={controls.onStatusChange}
            />
          </Field>
        ),
      ...(!controls.loading && status && { clear: () => controls.onStatusChange('alle') }),
    },
  ];
  return (
    <ListContentFrame
      phoneFilter={<ListFilterSheet filters={filters} loading={Boolean(controls.loading)} />}
      filters={<ListFilters filters={filters} loading={Boolean(controls.loading)} />}
      chips={<ListFilterChips filters={filters} />}
      search={{
        label: 'Rechnungen durchsuchen',
        placeholder: 'Nummer, Kunde…',
        refresh: INVOICE_REFRESH.label,
        ...(controls.loading ? controls : { value: controls.search, onChange: controls.onSearchChange }),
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
  return <InvoiceResults controls={{ loading: true }} results={{ kind: 'loading', skeleton: rows }} />;
}
