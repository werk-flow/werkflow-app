'use client';

import { useRef, useState } from 'react';
import { ListPageContent } from '@/components/shared/list-page';
import { ListPreviewSkeleton } from '@/components/shared/list-rows';
import { PageActionButton } from '@/components/shared/page-action';
import type { RegionState } from '@/components/shared/section';
import { useMediaQuery } from '@/hooks/use-media-query';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type {
  RequestListEntry,
  RequestListQuery,
  RequestPage,
  RequestStatusFilter,
} from '@/lib/requests/list-page';
import { REQUEST_LIST } from './request-list-copy';
import { RequestPreview, RequestRows } from './request-list-rows';
import { useCallbackOverdue } from './use-callback-overdue';

type AnfragenContentProps = { query: RequestListQuery } & (
  | (RequestPage & { failed?: false })
  | { failed: true }
);

const FILTER_TABS: Array<{ value: RequestStatusFilter; label: string }> = [
  { value: 'aktiv', label: 'Aktiv' },
  { value: 'umgewandelt', label: 'Umgewandelt' },
  { value: 'geschlossen', label: 'Geschlossen' },
  { value: 'alle', label: 'Alle' },
];

export function AnfragenContentSkeleton() {
  return (
    <ListPageContent
      tabs={{ label: 'Anfragestatus', items: FILTER_TABS, loading: true }}
      search={{ ...REQUEST_LIST.search, loading: true }}
      results={{ kind: 'loading', skeleton: <RequestRows /> }}
      detail={<ListPreviewSkeleton />}
    />
  );
}

function useRequestPreview(entries: RequestListEntry[], query: RequestListQuery) {
  // `ListPageContent` shows its detail from the 2xl breakpoint; the server draws it for CSS to hide.
  const narrow = useMediaQuery('(width < 96rem)');
  const opener = useRef<HTMLButtonElement>(null);
  const scope = JSON.stringify([
    entries[0]?.request.organizationId,
    query.status,
    query.search,
    query.page,
    narrow,
  ]);
  // The first request stays selected when a refresh puts a newer one above it; `null` is a closed preview.
  const first = entries[0]?.request.id;
  const [selection, select] = useState<{ scope: string; id: string | null | undefined }>({
    scope,
    id: first,
  });
  const row = entries.find((entry) => entry.request.id === selection.id);
  if (selection.scope !== scope || (selection.id !== null && !row && selection.id !== first))
    select({ scope, id: first });
  return {
    current: narrow ? undefined : row,
    opener,
    preview: narrow ? undefined : (id: string) => select({ scope, id }),
    close() {
      opener.current?.focus();
      select({ scope, id: null });
    },
  };
}

function emptyResults(hasAnyRequest: boolean, reset: () => void): RegionState {
  return {
    kind: 'empty',
    empty: hasAnyRequest
      ? {
          title: 'Keine Anfragen gefunden',
          reason: 'Zu Suche und Status passt keine Anfrage.',
          onReset: reset,
        }
      : {
          title: 'Noch keine Anfragen',
          reason: 'Anfragen entstehen, wenn ein Kunde anruft oder schreibt.',
          action: <PageActionButton variant="outline">Erste Anfrage erfassen</PageActionButton>,
        },
  };
}

/**
 * The server selects the page: status scope, search and the count apply in
 * the database before the page boundary, and the URL owns that state. A
 * Realtime event reads the current selection again.
 */
export function AnfragenContent(props: AnfragenContentProps) {
  const { query } = props;
  const entries = props.failed ? [] : props.entries;
  const { current, opener, preview, close } = useRequestPreview(entries, query);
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

  const results: RegionState = props.failed
    ? { kind: 'failed', message: 'Die Anfragen konnten nicht geladen werden' }
    : entries.length
      ? {
          kind: 'ready',
          content: <RequestRows rows={{ entries, isOverdue, current, opener, preview }} />,
        }
      : emptyResults(props.hasAnyRequest, () => {
          setSearch('');
          setStatus('alle');
          navigation.navigate({ q: null, status: 'alle', page: null });
        });

  const tabs = {
    label: 'Anfragestatus',
    items: FILTER_TABS,
    value: shownStatus,
    onChange: (value: RequestStatusFilter) => {
      setSearch(shownSearch);
      setStatus(value);
      navigation.navigate({ status: value, page: 1 });
    },
  };
  const searchField = {
    ...REQUEST_LIST.search,
    value: shownSearch,
    onChange: (value: string) => {
      setStatus(shownStatus);
      setSearch(value);
      navigation.navigate({ q: value, page: 1 }, 250);
    },
  };
  return (
    <ListPageContent
      tabs={tabs}
      search={searchField}
      results={results}
      {...(!props.failed && {
        pagination: {
          label: REQUEST_LIST.title,
          page: query.page,
          total: props.total,
          busy: navigation.busy,
          onPageChange: (page: number) => navigation.navigate({ page }),
        },
      })}
      {...(current && {
        detail: <RequestPreview entry={current} overdue={isOverdue(current)} onClose={close} />,
      })}
    />
  );
}
