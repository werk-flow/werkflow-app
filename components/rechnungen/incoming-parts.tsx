'use client';
import { CircleDashed } from 'lucide-react';
import type { ReactNode } from 'react';
import { ListPageRows } from '@/components/shared/list-page-frame';
import { ListResultSkeleton } from '@/components/shared/list-result-frame';
import { ColumnsTableHeader, SkeletonRows, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { Table, TableBody } from '@/components/ui/table';
import { incomingLabels, type IncomingQuery } from '@/lib/incoming-invoices/list';

export const incomingSearch = {
  label: 'Eingangsrechnungen durchsuchen',
  placeholder: 'Nummer, Lieferant…',
  refresh: 'Liste aktualisieren',
};
export function statusFilter(status: IncomingQuery['status']) {
  return {
    label: 'Status',
    icon: CircleDashed,
    value: incomingLabels[status],
    opensNarrowed: status !== 'all',
  };
}
const columns: SkeletonColumn[] = [
  { id: 'supplier', header: 'Lieferant' },
  { id: 'number', header: 'Rechnungsnummer', className: 'w-40 lg:w-48' },
  { id: 'deadline', header: 'Frist', className: 'w-52' },
  { id: 'state', header: 'Status', className: 'w-32' },
  { id: 'gross', header: 'Brutto', numeric: true, className: 'w-32' },
];

export function IncomingTable({ children }: { children: ReactNode }) {
  return (
    <div className="hidden md:block">
      <Table list scrollLabel="Eingangsrechnungen">
        <ColumnsTableHeader columns={columns} />
        <TableBody>{children}</TableBody>
      </Table>
    </div>
  );
}
export function IncomingRowsSkeleton() {
  return (
    <div role="status" aria-label="Eingangsrechnungen werden geladen">
      <ListPageRows composed>
        {Array.from({ length: 6 }, (_, index) => (
          <ListResultSkeleton
            key={index}
            status={<span className="h-5 w-20" />}
            meta={<span className="h-4" />}
          />
        ))}
      </ListPageRows>
      <IncomingTable>
        <SkeletonRows columns={columns} interactive />
      </IncomingTable>
    </div>
  );
}
