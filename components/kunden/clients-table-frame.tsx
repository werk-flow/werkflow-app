'use client';

import type { ComponentProps } from 'react';
import { ListContentFrame, ListPageRows } from '@/components/shared/list-page-frame';
import { ListPreviewSkeleton, ListResultSkeleton } from '@/components/shared/list-result-frame';
import { Skeleton } from '@/components/ui/skeleton';
import {
  ColumnsTableHeader,
  hiddenHeader,
  SkeletonRows,
  type SkeletonColumn,
} from '@/components/ui/skeleton-table';
import { Table, TableBody } from '@/components/ui/table';
import type { CustomerListView } from '@/lib/clients/list-page';

// The organization switch loads this frame without the customer actions or their dialogs.
export const CUSTOMER_PRIMARY = { label: 'Kunde hinzufügen', docked: true };
const VIEWS: { value: CustomerListView; label: string }[] = [
  { value: 'aktiv', label: 'Aktive Kunden' },
  { value: 'archiviert', label: 'Archivierte' },
];

type Content = ComponentProps<typeof ListContentFrame<CustomerListView>>;

export function CustomerResults({
  tabs,
  search,
  detail,
  ...content
}: Pick<Content, 'results' | 'resetKey'> & {
  detail?: Content['detail'] | undefined;
  pagination?: Content['pagination'];
  tabs: { loading: true } | { value: CustomerListView; onChange: (value: CustomerListView) => void };
  search:
    | { loading: true }
    | Omit<Extract<Content['search'], { value: string }>, 'label' | 'placeholder' | 'refresh'>;
}) {
  // While the list loads, its preview already has its place.
  const beside = 'loading' in search ? <ListPreviewSkeleton /> : detail;
  return (
    <ListContentFrame
      tabs={{ label: 'Kunden anzeigen', items: VIEWS, ...tabs }}
      search={{
        label: 'Kunden durchsuchen',
        placeholder: 'Kunde, Ansprechpartner, Einsatzort…',
        refresh: 'Tabelle aktualisieren',
        ...search,
      }}
      {...(beside && { detail: beside })}
      {...content}
    />
  );
}

export const CLIENT_COLUMNS: readonly SkeletonColumn[] = [
  {
    id: 'name',
    header: 'Name',
    className: 'w-2/5',
    skeleton: (
      <div className="space-y-0.5">
        <Skeleton className="h-5 w-2/3" />
        <Skeleton className="h-4 w-3/4" />
      </div>
    ),
  },
  { id: 'type', header: 'Typ', className: 'w-28', skeleton: <Skeleton className="h-4 w-20" /> },
  { id: 'phone', header: 'Telefon', className: 'w-36', skeleton: <Skeleton className="h-4 w-2/3" /> },
  { id: 'email', header: 'E-Mail', skeleton: <Skeleton className="h-4 w-3/4" /> },
  {
    id: 'actions',
    header: hiddenHeader('Aktionen'),
    className: 'w-14',
    skeleton: <Skeleton className="mx-auto size-4" />,
  },
];

export function ClientsTableSkeleton() {
  return (
    <>
      <ListPageRows composed>
        {Array.from({ length: 7 }, (_, index) => (
          <ListResultSkeleton
            key={index}
            status={<span className="h-4 w-16" />}
            subtitle=" "
            meta={<span className="h-4" />}
            actions
          />
        ))}
      </ListPageRows>
      <div className="hidden md:block">
        <Table list className="table-fixed">
          <ColumnsTableHeader columns={CLIENT_COLUMNS} />
          <TableBody>
            <SkeletonRows columns={CLIENT_COLUMNS} rows={8} interactive />
          </TableBody>
        </Table>
      </div>
    </>
  );
}
