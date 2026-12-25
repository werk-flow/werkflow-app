import type { ComponentProps, ReactNode } from 'react';

import { ListContentFrame, ListPageRows } from '@/components/shared/list-page-frame';
import { ListRow } from '@/components/ui/list-row';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { ColumnsTableHeader, SkeletonRows, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { Table, TableBody } from '@/components/ui/table';
import { PROBLEM_REPORT_STATUS_LABELS } from '@/lib/problem-reports/messages';
import {
  SUPPORT_QUEUE_BUCKET_FILTERS,
  type SupportQueueBucketFilter,
  type SupportQueueStatusFilter,
} from '@/lib/problem-reports/schemas';
import { PROBLEM_REPORT_BUCKET_LABELS } from '@/lib/problem-reports/support-messages';
import { NOT_SORTED, REPORT_PAGE, SUPPORT_QUEUE_SUBTITLE } from './report-labels';

// The frame of support's queue, which the list and its skeleton share.

export const SUPPORT_QUEUE_PRIMARY = { label: 'Meldung aufnehmen', docked: true };

/** On a phone the summary keeps two lines, so the range that arrives later moves nothing below it. */
export function SupportQueueSummary({ children }: { children?: ReactNode }) {
  return (
    <div className="min-h-10 sm:min-h-0">
      {SUPPORT_QUEUE_SUBTITLE} {children}
    </div>
  );
}

const STATUS_TABS: { value: SupportQueueStatusFilter; label: string }[] = [
  { value: 'offen', label: 'Offen' },
  { value: 'eingegangen', label: PROBLEM_REPORT_STATUS_LABELS.eingegangen },
  { value: 'in_bearbeitung', label: PROBLEM_REPORT_STATUS_LABELS.in_bearbeitung },
  { value: 'erledigt', label: PROBLEM_REPORT_STATUS_LABELS.erledigt },
  { value: 'abgelehnt', label: PROBLEM_REPORT_STATUS_LABELS.abgelehnt },
  { value: 'alle', label: 'Alle' },
];
const BUCKET_FILTER_LABELS: Record<SupportQueueBucketFilter, string> = {
  alle: 'Alle',
  ohne: NOT_SORTED,
  ...PROBLEM_REPORT_BUCKET_LABELS,
};

/** One tap opens the choices: a single filter needs no sheet. */
function BucketFilter({
  value,
  onChange,
}: {
  value: SupportQueueBucketFilter;
  onChange: (value: SupportQueueBucketFilter) => void;
}) {
  const label = REPORT_PAGE.triage.bucket;
  return (
    <Select
      value={value}
      onValueChange={(next) =>
        onChange(SUPPORT_QUEUE_BUCKET_FILTERS.find((bucket) => bucket === next) ?? 'alle')
      }
    >
      <SelectTrigger className="h-11 w-auto max-w-full md:h-9" aria-label={label}>
        <SelectValue>
          <span className="font-medium text-muted-foreground">
            {label}: <span className="font-semibold text-foreground">{BUCKET_FILTER_LABELS[value]}</span>
          </span>
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {SUPPORT_QUEUE_BUCKET_FILTERS.map((bucket) => (
          <SelectItem key={bucket} value={bucket}>
            {BUCKET_FILTER_LABELS[bucket]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

type Content = ComponentProps<typeof ListContentFrame<SupportQueueStatusFilter>>;

export function SupportQueueFrame({
  status,
  bucket,
  ...content
}: Pick<Content, 'results' | 'pagination'> & {
  status:
    | { loading: true }
    | { value: SupportQueueStatusFilter; onChange: (value: SupportQueueStatusFilter) => void };
  bucket: { loading: true } | ComponentProps<typeof BucketFilter>;
}) {
  const filter =
    'loading' in bucket ? <Skeleton className="h-11 w-42 md:h-9 md:w-40" /> : <BucketFilter {...bucket} />;
  return (
    <ListContentFrame
      tabs={{ label: 'Status', items: STATUS_TABS, ...status }}
      phoneFilter={filter}
      filters={filter}
      refresh={{ label: 'Meldungen aktualisieren', loading: 'loading' in bucket }}
      {...content}
    />
  );
}

const pill = <Skeleton className="h-[22px] w-28 rounded-sm" />;
const bucketPill = <Skeleton className="h-[22px] w-20 rounded-sm" />;

const SUPPORT_QUEUE_COLUMNS: readonly SkeletonColumn[] = [
  {
    id: 'sent',
    header: 'Gesendet',
    className: 'w-28 lg:w-[140px]',
    // The date and its time take a line each, so every row is this high.
    skeleton: (
      <div className="grid gap-1 py-0.5">
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-4 w-10" />
      </div>
    ),
  },
  {
    id: 'organization',
    header: 'Organisation',
    className: 'w-[18%]',
    skeleton: <Skeleton className="h-5 w-3/4" />,
  },
  { id: 'report', header: 'Meldung', skeleton: <Skeleton className="h-5 w-3/4" /> },
  {
    id: 'status',
    header: 'Status',
    // The longest status fits, so no column moves when the rows arrive.
    className: 'w-36',
    skeleton: (
      <>
        {pill}
        <div className="mt-1 lg:hidden">{bucketPill}</div>
      </>
    ),
  },
  {
    id: 'bucket',
    header: 'Einordnung',
    className: 'hidden w-[120px] lg:table-cell',
    skeleton: bucketPill,
  },
  {
    id: 'assignee',
    header: 'Zuständig',
    className: 'w-28 lg:w-[150px]',
    skeleton: <Skeleton className="h-5 w-24" />,
  },
];

export function SupportQueueTable({ children }: { children: ReactNode }) {
  return (
    <div className="hidden md:block">
      <Table list>
        <ColumnsTableHeader columns={SUPPORT_QUEUE_COLUMNS} />
        <TableBody>{children}</TableBody>
      </Table>
    </div>
  );
}

/** The tools and the rows while the queue is read. */
export function SupportQueueSkeleton() {
  return (
    <SupportQueueFrame
      status={{ loading: true }}
      bucket={{ loading: true }}
      results={{
        kind: 'loading',
        skeleton: (
          <>
            <ListPageRows composed>
              {Array.from({ length: 7 }, (_, index) => (
                <ListRow key={index} variant="result" interactive skeleton className="grid gap-0.5">
                  <div className="flex items-center justify-between gap-3">
                    <Skeleton className="my-1 h-4 w-40" />
                    {pill}
                  </div>
                  {bucketPill}
                  <Skeleton className="my-1 h-3 w-full" />
                  <Skeleton className="my-1 h-3 w-2/3" />
                  <Skeleton className="my-1 h-2 w-3/4" />
                </ListRow>
              ))}
            </ListPageRows>
            <SupportQueueTable>
              <SkeletonRows columns={SUPPORT_QUEUE_COLUMNS} interactive />
            </SupportQueueTable>
          </>
        ),
      }}
    />
  );
}
