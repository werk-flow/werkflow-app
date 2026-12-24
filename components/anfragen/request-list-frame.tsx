'use client';

import type { ComponentProps, ReactElement, ReactNode } from 'react';
import { ListContentFrame, ListPageRows } from '@/components/shared/list-page-frame';
import { ListResultSkeleton } from '@/components/shared/list-result-frame';
import { StatusPill } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { ColumnsTableHeader, SkeletonRows, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { Table, TableBody } from '@/components/ui/table';
import type { RequestStatusFilter } from '@/lib/requests/list-page';
import { REQUEST_LIST } from './request-list-copy';

// The organization switch loads this frame without the live rows, the preview or their icons.
const FILTER_TABS: { value: RequestStatusFilter; label: string }[] = [
  { value: 'aktiv', label: 'Aktiv' },
  { value: 'umgewandelt', label: 'Umgewandelt' },
  { value: 'geschlossen', label: 'Geschlossen' },
  { value: 'alle', label: 'Alle' },
];

type Content = ComponentProps<typeof ListContentFrame<RequestStatusFilter>>;

export function RequestResults({
  tabs,
  search,
  detail,
  ...content
}: Pick<Content, 'results' | 'resetKey' | 'pagination'> & {
  tabs: { loading: true } | { value: RequestStatusFilter; onChange: (value: RequestStatusFilter) => void };
  search: { loading: true } | { value: string; onChange: (value: string) => void };
  detail: ReactElement | undefined;
}) {
  return (
    <ListContentFrame
      tabs={{ label: 'Anfragestatus', items: FILTER_TABS, ...tabs }}
      search={{ ...REQUEST_LIST.search, ...search }}
      {...(detail && { detail })}
      {...content}
    />
  );
}

const REQUEST_COLUMNS: readonly SkeletonColumn[] = [
  {
    id: 'summary',
    header: 'Anliegen',
    skeleton: (
      <div className="space-y-1">
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-3 w-2/3" />
      </div>
    ),
  },
  {
    id: 'status',
    header: 'Status',
    skeleton: (
      <div className="flex gap-2">
        <Skeleton className="h-5 w-16" />
        <Skeleton className="h-5 w-12" />
      </div>
    ),
  },
  {
    id: 'receivedAt',
    header: 'Eingegangen',
    className: 'w-36',
    skeleton: <Skeleton className="h-4 w-28" />,
  },
  {
    id: 'assignee',
    header: 'Zuständig',
    className: 'w-[170px]',
    skeleton: (
      <div className="flex items-center gap-2">
        <Skeleton className="size-6 rounded-full" />
        <Skeleton className="h-4 w-20" />
      </div>
    ),
  },
];

/** The table around the live rows and their placeholders, so both share one set of column widths. */
export function RequestTable({ children }: { children: ReactNode }) {
  return (
    <div className="hidden md:block">
      <Table list>
        <colgroup>
          <col style={{ width: '44%' }} />
          <col />
          <col />
          <col />
        </colgroup>
        <ColumnsTableHeader columns={REQUEST_COLUMNS} />
        <TableBody>{children}</TableBody>
      </Table>
    </div>
  );
}

export function RequestRowsSkeleton() {
  const count = 5;
  return (
    <>
      <ListPageRows composed>
        {Array.from({ length: count }, (_, index) => (
          <ListResultSkeleton
            key={index}
            status={
              <StatusPill domain="request" state="offen">
                Offen
              </StatusPill>
            }
            subtitle=" "
            meta={
              <StatusPill domain="requestUrgency" state="normal" size="sm">
                Normal
              </StatusPill>
            }
          />
        ))}
      </ListPageRows>
      <RequestTable>
        <SkeletonRows columns={REQUEST_COLUMNS} rows={count} interactive />
      </RequestTable>
    </>
  );
}
