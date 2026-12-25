import type { ReactNode } from 'react';
import { ListContentFrame, ListPageRows } from '@/components/shared/list-page-frame';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';
import { ColumnsTableHeader, SkeletonRows, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { Table, TableBody } from '@/components/ui/table';

const status = <Skeleton className="h-[22px] w-24 rounded-sm" />;

const REPORT_COLUMNS: readonly SkeletonColumn[] = [
  { id: 'number', header: 'Nr.', className: 'w-[72px]', skeleton: <Skeleton className="h-5 w-8" /> },
  { id: 'sent', header: 'Gesendet', className: 'w-44', skeleton: <Skeleton className="h-5 w-32" /> },
  { id: 'status', header: 'Status', className: 'w-[140px]', skeleton: status },
  {
    id: 'description',
    header: 'Beschreibung',
    className: 'min-w-56',
    skeleton: <Skeleton className="h-5 w-3/4" />,
  },
  {
    id: 'response',
    header: 'Antwort vom Support',
    className: 'min-w-56',
    skeleton: <Skeleton className="h-5 w-1/2" />,
  },
];

/** The sum of the column widths. Below it, each column would shrink to its content and move when the reports arrive. */
const TABLE_MIN_WIDTH = 836;

export function ReportTable({ children }: { children: ReactNode }) {
  return (
    <div className="hidden md:block">
      <Table list scrollLabel="Meine Meldungen" style={{ minWidth: TABLE_MIN_WIDTH }}>
        <ColumnsTableHeader columns={REPORT_COLUMNS} />
        <TableBody>{children}</TableBody>
      </Table>
    </div>
  );
}

export function OwnProblemReportListSkeleton() {
  return (
    <ListContentFrame
      results={{
        kind: 'loading',
        skeleton: (
          <>
            <ListPageRows composed>
              {Array.from({ length: 7 }, (_, index) => (
                <ListRow key={index} variant="result" skeleton className="grid gap-0.5">
                  <div className="flex items-center justify-between gap-3">
                    <Skeleton className="my-1 h-3 w-12" />
                    {status}
                  </div>
                  <Skeleton className="my-1 h-2 w-28" />
                  <Skeleton className="my-1 h-3 w-full" />
                  <Skeleton className="my-1 h-3 w-2/3" />
                </ListRow>
              ))}
            </ListPageRows>
            <ReportTable>
              <SkeletonRows columns={REPORT_COLUMNS} />
            </ReportTable>
          </>
        ),
      }}
    />
  );
}
