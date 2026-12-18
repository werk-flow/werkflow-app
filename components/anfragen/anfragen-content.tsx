'use client';

import { useRecordNavigation } from '@/components/shared/record-title';
import { ListPageContent, ListPageRows } from '@/components/shared/list-page';
import type { RegionState } from '@/components/shared/section';
import { REQUEST_LIST } from './request-list-copy';
import { rowIntentPrefetch } from '@/lib/ui/row-intent';
import { PageActionButton } from '@/components/shared/page-action';
import { formatBerlinDateTime as formatReceivedAt } from '@/lib/utils';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { Skeleton } from '@/components/ui/skeleton';
import { ColumnsTableHeader, SkeletonRows, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type {
  RequestListEntry,
  RequestListQuery,
  RequestPage,
  RequestStatusFilter,
} from '@/lib/requests/list-page';
import { REQUEST_CATEGORY_LABELS } from '@/lib/requests/types';
import { CallbackOverdueBadge, RequestStatusBadge, RequestUrgencyBadge } from './request-badges';
import { useCallbackOverdue } from './use-callback-overdue';

type AnfragenContentProps = RequestPage & { query: RequestListQuery };

const FILTER_TABS: Array<{ value: RequestStatusFilter; label: string }> = [
  { value: 'aktiv', label: 'Aktiv' },
  { value: 'umgewandelt', label: 'Umgewandelt' },
  { value: 'geschlossen', label: 'Geschlossen' },
  { value: 'alle', label: 'Alle' },
];

// One column definition for the loaded table and its skeleton (design canon):
// header count, widths and hover cannot drift apart.
const BADGE_CELL = <Skeleton className="h-5 w-16 rounded-full" />;
const REQUEST_COLUMNS: readonly SkeletonColumn[] = [
  {
    id: 'number',
    header: 'Nr.',
    className: 'w-[110px]',
    skeleton: <Skeleton className="h-4 w-16" />,
  },
  { id: 'summary', header: 'Anliegen', skeleton: <Skeleton className="h-4 w-3/4" /> },
  {
    id: 'caller',
    header: 'Kunde / Anrufer',
    className: 'w-[18%]',
    skeleton: <Skeleton className="h-4 w-28" />,
  },
  {
    id: 'category',
    header: 'Kategorie',
    className: 'w-[140px]',
    skeleton: <Skeleton className="h-4 w-20" />,
  },
  { id: 'urgency', header: 'Dringlichkeit', className: 'w-[110px]', skeleton: BADGE_CELL },
  { id: 'status', header: 'Status', className: 'w-[120px]', skeleton: BADGE_CELL },
  {
    id: 'receivedAt',
    header: 'Eingegangen',
    className: 'w-[140px]',
    skeleton: <Skeleton className="h-4 w-28" />,
  },
  {
    id: 'assignee',
    header: 'Zuständig',
    className: 'w-[15%]',
    skeleton: <Skeleton className="h-4 w-24" />,
  },
];

/** Same frame as the loaded list; rows hover because loaded rows navigate. */
function AnfragenTableSkeleton({ count }: { count: number }) {
  return (
    <>
      <ListPageRows loading={count}>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-5 w-2/3" />
            {BADGE_CELL}
          </div>
          <div className="mt-1 flex items-center gap-2">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-4 w-24" />
          </div>
          <div className="mt-1.5">{BADGE_CELL}</div>
        </div>
      </ListPageRows>
      <div className="hidden md:block">
        <Table>
          <ColumnsTableHeader columns={REQUEST_COLUMNS} />
          <TableBody>
            <SkeletonRows columns={REQUEST_COLUMNS} rows={count} interactive />
          </TableBody>
        </Table>
      </div>
    </>
  );
}

function requestCallerLabel(entry: RequestListEntry): string {
  if (entry.clientName) return entry.clientName;
  if (entry.request.callerName) return `${entry.request.callerName} (neu)`;
  return 'Unbekannte/r Anrufer/in';
}

export function AnfragenContentSkeleton() {
  return (
    <ListPageContent
      tabs={{ label: 'Anfragestatus', items: FILTER_TABS, loading: true }}
      search={{ ...REQUEST_LIST.search, loading: true }}
      results={{ kind: 'loading', skeleton: <AnfragenTableSkeleton count={5} /> }}
    />
  );
}

/** Phone rows; each is a real link for keyboard and middle-click. */
function AnfragenRows({
  entries,
  isOverdue,
}: {
  entries: RequestListEntry[];
  isOverdue: (entry: RequestListEntry) => boolean;
}) {
  const remember = useRecordNavigation();
  return (
    <ListPageRows>
      {entries.map((entry) => (
        <Link
          key={entry.request.id}
          href={`/anfragen/${entry.request.id}`}
          onNavigate={() => remember?.(`/anfragen/${entry.request.id}`, entry.request.summary)}
          aria-label={`Anfrage öffnen: ${entry.request.summary}`}
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <p className="min-w-0 truncate text-sm font-medium">{entry.request.summary}</p>
              <RequestStatusBadge status={entry.request.status} />
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
              <span className="truncate">{requestCallerLabel(entry)}</span>
              <span className="text-muted-foreground">&middot;</span>
              <span>{REQUEST_CATEGORY_LABELS[entry.request.category]}</span>
              <span className="text-muted-foreground">&middot;</span>
              <span>{formatReceivedAt(entry.request.receivedAt)}</span>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <RequestUrgencyBadge urgency={entry.request.urgency} />
              {isOverdue(entry) && <CallbackOverdueBadge />}
              {entry.convertedLabel && (
                <span className="text-xs text-muted-foreground">→ {entry.convertedLabel}</span>
              )}
            </div>
          </div>
        </Link>
      ))}
    </ListPageRows>
  );
}

/** Desktop table; a row navigates on click and prefetches on intent. */
function AnfragenTable({
  entries,
  isOverdue,
}: {
  entries: RequestListEntry[];
  isOverdue: (entry: RequestListEntry) => boolean;
}) {
  const router = useRouter();
  const remember = useRecordNavigation();
  return (
    <div className="hidden md:block">
      <Table>
        <ColumnsTableHeader columns={REQUEST_COLUMNS} />
        <TableBody>
          {entries.map((entry) => (
            <TableRow
              key={entry.request.id}
              interactive
              onClick={() => {
                const href = `/anfragen/${entry.request.id}`;
                remember?.(href, entry.request.summary);
                router.push(href);
              }}
              {...rowIntentPrefetch(() => router.prefetch(`/anfragen/${entry.request.id}`))}
            >
              <TableCell className="whitespace-nowrap text-muted-foreground">
                {entry.request.requestNumber || '—'}
              </TableCell>
              <TableCell className="max-w-0">
                {/* Real link inside the clickable row for keyboard users,
                    middle-click, and Cmd+Click. */}
                <Link
                  href={`/anfragen/${entry.request.id}`}
                  onNavigate={() => remember?.(`/anfragen/${entry.request.id}`, entry.request.summary)}
                  onClick={(e) => e.stopPropagation()}
                  className="block truncate font-medium focus-control rounded-sm"
                >
                  {entry.request.summary}
                </Link>
                {entry.convertedLabel && (
                  <p className="truncate text-xs text-muted-foreground">→ {entry.convertedLabel}</p>
                )}
              </TableCell>
              <TableCell className="max-w-0">
                <p className="truncate">{requestCallerLabel(entry)}</p>
              </TableCell>
              <TableCell>{REQUEST_CATEGORY_LABELS[entry.request.category]}</TableCell>
              <TableCell>
                <RequestUrgencyBadge urgency={entry.request.urgency} />
              </TableCell>
              <TableCell>
                <div className="flex flex-wrap items-center gap-1.5">
                  <RequestStatusBadge status={entry.request.status} />
                  {isOverdue(entry) && <CallbackOverdueBadge />}
                </div>
              </TableCell>
              <TableCell className="text-muted-foreground">
                {formatReceivedAt(entry.request.receivedAt)}
              </TableCell>
              <TableCell className="max-w-0">
                <p className="truncate">{entry.assigneeName || '—'}</p>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/**
 * The server selects the page: status scope, search and the count apply in
 * the database before the page boundary, and the URL owns that state. A
 * Realtime event reads the current selection again.
 */
export function AnfragenContent({ entries, total, hasAnyRequest, query }: AnfragenContentProps) {
  const navigation = useListNavigation();
  // The typed text and the chosen tab stay ahead of the URL while the read is
  // under way, so both react in the first frame.
  const [search, setSearch] = useState(query.search);
  const [status, setStatus] = useState(query.status);
  const shownSearch = navigation.busy ? search : query.search;
  const shownStatus = navigation.busy ? status : query.status;

  useRealtimeRouterRefresh({
    tables: ['client_requests', 'clients'],
  });
  const callbackOverdue = useCallbackOverdue(entries.map((entry) => entry.request));
  const isOverdue = (entry: RequestListEntry) => callbackOverdue(entry.request, entry.callbackOverdue);

  const results: RegionState = entries.length
    ? {
        kind: 'ready',
        content: (
          <>
            <AnfragenRows entries={entries} isOverdue={isOverdue} />
            <AnfragenTable entries={entries} isOverdue={isOverdue} />
          </>
        ),
      }
    : {
        kind: 'empty',
        empty: hasAnyRequest
          ? {
              title: 'Keine Anfragen gefunden',
              reason: 'Zu Suche und Status passt keine Anfrage.',
              onReset: () => {
                setSearch('');
                // Active requests may be the very ones missing.
                setStatus('alle');
                navigation.navigate({ q: null, status: 'alle', page: null });
              },
            }
          : {
              title: 'Noch keine Anfragen',
              reason: 'Anfragen entstehen, wenn ein Kunde anruft oder schreibt.',
              action: <PageActionButton variant="outline">Erste Anfrage erfassen</PageActionButton>,
            },
      };

  return (
    <ListPageContent
      tabs={{
        label: 'Anfragestatus',
        items: FILTER_TABS,
        value: shownStatus,
        onChange: (value) => {
          setSearch(shownSearch);
          setStatus(value);
          navigation.navigate({ status: value, page: 1 });
        },
      }}
      search={{
        ...REQUEST_LIST.search,
        value: shownSearch,
        onChange: (value) => {
          setStatus(shownStatus);
          setSearch(value);
          navigation.navigate({ q: value, page: 1 }, 250);
        },
      }}
      results={results}
      pagination={{
        label: REQUEST_LIST.title,
        page: query.page,
        total,
        busy: navigation.busy,
        onPageChange: (page) => navigation.navigate({ page }),
      }}
    />
  );
}
