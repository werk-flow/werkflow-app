import { ExternalLink } from 'lucide-react';
import { ListResultSkeleton } from '@/components/shared/list-result-frame';
import { Section } from '@/components/shared/section';
import { ColumnsTableHeader, SkeletonRows, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { Table, TableBody } from '@/components/ui/table';
import { useMediaQuery } from '@/hooks/use-media-query';
import type { ReactNode } from 'react';

const columns: SkeletonColumn[] = [
  { id: 'line', header: 'Position' },
  { id: 'ordered', header: 'Bestellt', numeric: true },
  { id: 'received', header: 'Geliefert', numeric: true },
  { id: 'invoiced', header: 'Berechnet', numeric: true },
  { id: 'price', header: 'Preis netto', numeric: true },
];

export function ComparisonTable({ children }: { children?: ReactNode }) {
  return (
    <Table className="hidden md:table" scrollLabel="Vergleich der Positionen">
      <ColumnsTableHeader columns={columns} />
      <TableBody>{children ?? <SkeletonRows columns={columns} rows={3} />}</TableBody>
    </Table>
  );
}

export function ComparisonSkeleton() {
  const wide = useMediaQuery('(min-width: 48rem)');
  return (
    <Section
      title="Bestellung und Lieferung"
      action={{ label: 'Öffnen', icon: ExternalLink, loading: true }}
      state={{
        kind: 'ready',
        content: (
          <div role="status" aria-label="Vergleich wird geladen">
            {wide ? (
              <ComparisonTable />
            ) : (
              Array.from({ length: 3 }, (_, i) => (
                <ListResultSkeleton key={i} meta="Bestellt · Geliefert · Berechnet" />
              ))
            )}
          </div>
        ),
      }}
    />
  );
}
