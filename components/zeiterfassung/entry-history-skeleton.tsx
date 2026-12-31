import type { ReactNode } from 'react';
import { Clock, Users } from 'lucide-react';
import { DetailColumns } from '@/components/shared/detail-columns';
import {
  FILTER_TRIGGER,
  INLINE_FILTER_ICON,
  ListFiltersSkeleton,
  ListFilterSheetSkeleton,
} from '@/components/shared/list-filter-buttons';
import { ListDayTitle, SectionTitle } from '@/components/shared/section-title';
import { ButtonSkeleton, IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton, skeletonProps } from '@/components/ui/skeleton';
import { SkeletonRows, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { Table, TableBody, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { HistoryLayout } from './entry-history-read';

// The page's loading view draws these rows before the history's own code arrives, so this file imports
// none of that code and no control: what it imports loads with every page that can lead here.

// Entry rows do nothing on click, so neither they nor their skeletons hover.
const ENTRY_HISTORY_COLUMNS: readonly (SkeletonColumn & { width?: string })[] = [
  { id: 'employee', header: 'Mitarbeiter', className: 'w-36', skeleton: <Skeleton className="h-4 w-28" /> },
  { id: 'type', header: 'Typ', className: 'w-32', skeleton: <Skeleton className="h-4 w-20" /> },
  { id: 'timestamp', header: 'Zeitstempel', className: 'w-40', skeleton: <Skeleton className="h-4 w-32" /> },
  { id: 'status', header: 'Status', className: 'w-32', skeleton: <Skeleton className="h-5 w-24" /> },
  {
    id: 'manual',
    header: 'Manuell',
    width: 'calc(var(--spacing) * 18)',
    skeleton: <Skeleton className="h-4 w-8" />,
  },
  {
    id: 'reviewedAt',
    header: 'Bearbeitet am',
    className: 'w-40',
    skeleton: <Skeleton className="h-4 w-32" />,
  },
  {
    id: 'actions',
    header: 'Aktionen',
    className: 'w-40 text-right',
    skeleton: <Skeleton className="ml-auto md:h-7.5 w-28" />,
  },
];

// A sideways scroller traps CSS sticky. Move the real head only vertically, leaving its
// columns and horizontal scrolling to the table. Fitting tables keep native sticky.
function pinOverflowHeader(head: HTMLTableSectionElement | null) {
  const historyTable = head?.closest('table');
  const region = historyTable?.closest('[data-scroll-region]');
  const body = region?.closest('[data-page-body]');
  if (!head || !historyTable || !region || !body) return;

  const pin = () => {
    const rect = historyTable.getBoundingClientRect();
    const offset = Math.min(body.getBoundingClientRect().top - rect.top, rect.height - head.offsetHeight);
    head.style.translate = offset > 0 ? `0 ${offset}px` : '';
  };
  const observer = new ResizeObserver(() => {
    if (region.scrollWidth > region.clientWidth) {
      body.addEventListener('scroll', pin);
      pin();
    } else {
      body.removeEventListener('scroll', pin);
      head.style.translate = '';
    }
  });
  observer.observe(historyTable);
  observer.observe(region);
  // Resolving the corrections above the table can move it without resizing it.
  if (body.firstElementChild) observer.observe(body.firstElementChild);
  return () => {
    observer.disconnect();
    body.removeEventListener('scroll', pin);
  };
}

// Let the shared header size the columns, even when the page has no review dates or long actions.
export function OfficeHistoryTable({ children }: { children: ReactNode }) {
  return (
    <div className="hidden md:block">
      <Table list className="table-fixed">
        <TableHeader ref={pinOverflowHeader} className="relative z-10 bg-background">
          <TableRow>
            {ENTRY_HISTORY_COLUMNS.map((column) => (
              <TableHead
                key={column.id}
                className={column.className}
                style={column.width ? { width: column.width } : undefined}
              >
                {column.header}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>{children}</TableBody>
      </Table>
    </div>
  );
}

export const ADD_TIME = 'Zeit nachtragen';
export const HISTORY_TITLE = 'Zeiteinträge';
export const FROM_DATE = 'Von';
export const TO_DATE = 'Bis';
export const HISTORY_NAME = { maxWidth: 'calc(var(--spacing) * 50)' };
export const MEMBER_FILTER = { inline: true, label: 'Mitarbeiter', icon: Users, value: 'Alle Mitarbeiter' };
export const STATUS_FILTER = { inline: true, label: 'Status', icon: Clock, value: 'Alle' };

export function HistoryColumns({
  office,
  corrections,
  children,
}: {
  office: boolean;
  corrections: ReactNode;
  children: ReactNode;
}) {
  if (office)
    return (
      <div className="space-y-6">
        {corrections}
        {children}
      </div>
    );
  return (
    <DetailColumns layout="main-and-aside">
      <div className="min-w-0 @4xl/detail:order-last">{corrections}</div>
      <div className="min-w-0">{children}</div>
    </DetailColumns>
  );
}

export function HistoryToolbar({
  phone,
  desktop,
  refresh,
}: {
  phone: ReactNode;
  desktop: ReactNode;
  refresh: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <div className="md:hidden">{phone}</div>
      <div className="hidden flex-1 flex-wrap items-center gap-2.5 md:flex">{desktop}</div>
      <div className="ml-auto">{refresh}</div>
    </div>
  );
}

export function HistoryFrame({
  action,
  filters,
  children,
}: {
  action?: ReactNode;
  filters: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex min-w-0 flex-col gap-3.5" aria-labelledby="entry-history-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionTitle as="h2" id="entry-history-heading" className="text-foreground">
          {HISTORY_TITLE}
        </SectionTitle>
        {action}
      </div>
      {filters}
      {children}
    </section>
  );
}

export function HistoryLoading({ office }: { office: boolean }) {
  return (
    <HistoryFrame
      action={
        office && (
          <ButtonSkeleton variant="outline" size="sm">
            <span className="size-4" />
            {ADD_TIME}
          </ButtonSkeleton>
        )
      }
      filters={
        <HistoryToolbar
          phone={<ListFilterSheetSkeleton inlineIcon />}
          desktop={
            <>
              {/* Measure the same label and tabular digits without loading the calendar. */}
              {[FROM_DATE, TO_DATE].map((label) => (
                <ButtonSkeleton key={label} variant="outline" buttonClassName={FILTER_TRIGGER}>
                  <svg style={INLINE_FILTER_ICON} />
                  <span className="font-normal">{label}:</span>
                  <span className="flex tabular-nums">
                    <span>00</span>.<span>00</span>.<span>0000</span>
                  </span>
                </ButtonSkeleton>
              ))}
              <ListFiltersSkeleton filters={office ? [MEMBER_FILTER, STATUS_FILTER] : [STATUS_FILTER]} />
            </>
          }
          refresh={<IconButtonSkeleton />}
        />
      }
    >
      <EntryHistorySkeleton layout={office ? 'entries' : 'activities'} />
    </HistoryFrame>
  );
}

export const ACTIVITY_ROW = 'flex flex-col min-h-13 gap-2 md:flex-row md:items-center md:py-2';

function loadingRow(index: number, office: boolean) {
  // The label grows on phones. A fixed width puts the second action too far left.
  const action = (
    <Skeleton
      className="h-11 md:h-7.5"
      style={{ width: 'calc(var(--text-action) * 8 + var(--spacing) * 2)' }}
    />
  );
  return (
    <ListRow key={index} skeleton variant="result" className={office ? 'space-y-1' : ACTIVITY_ROW}>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-5 w-20" />
        </div>
        {office && <Skeleton className="h-5 w-32" />}
        {office && <Skeleton className="h-5 w-40" />}
      </div>
      {office ? (
        action
      ) : (
        <div className="flex flex-wrap items-center gap-1">
          {action}
          {/* Show a separately correctable end once per day. */}
          {index === 0 && (
            <Skeleton className="h-11 md:h-7.5" style={{ width: 'calc(var(--text-action) * 11)' }} />
          )}
        </div>
      )}
    </ListRow>
  );
}

export function EntryHistorySkeleton({ layout }: { layout: HistoryLayout }) {
  if (layout === 'activities')
    return (
      <div className="space-y-5" aria-hidden>
        {[3, 2].map((rows, day) => (
          <div key={day}>
            <ListDayTitle id={`history-day-loading-${day}`}>
              <span {...skeletonProps('h-4 w-52')} />
            </ListDayTitle>
            <div className="divide-y">
              {Array.from({ length: rows }, (_, index) => loadingRow(index, false))}
            </div>
          </div>
        ))}
      </div>
    );
  return (
    <div className="space-y-4">
      <Skeleton className="h-5 w-36" />
      <div className="divide-y md:hidden">
        {Array.from({ length: 6 }, (_, index) => loadingRow(index, true))}
      </div>
      <OfficeHistoryTable>
        <SkeletonRows columns={ENTRY_HISTORY_COLUMNS} rows={8} />
      </OfficeHistoryTable>
    </div>
  );
}
