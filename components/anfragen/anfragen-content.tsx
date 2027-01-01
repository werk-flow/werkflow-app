'use client';

import { useState } from 'react';
import { ListPagePager } from '@/components/shared/list-page';
import { useRowPreview } from '@/components/shared/list-preview';
import { PageActionButton } from '@/components/shared/page-action';
import type { RegionState } from '@/components/shared/section';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { RequestListEntry, RequestListQuery, RequestPage } from '@/lib/requests/list-page';
import { REQUEST_LIST } from './request-list-copy';
import { RequestResults } from './request-list-frame';
import { RequestPreview, RequestListRows } from './request-list-rows';
import { useCallbackOverdue } from './use-callback-overdue';

type AnfragenContentProps = { activeOrgId: string; query: RequestListQuery } & (
  | (RequestPage & { failed?: false })
  | { failed: true }
);

const LIVE_TABLES = [
  'client_requests',
  'clients',
  // Who may be responsible for an Anfrage.
  'employee_records',
  'organization_members',
  'personnel_access_lifecycles',
  'personnel_onboarding_requirements',
] as const;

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
  const { activeOrgId, query } = props;
  const entries = props.failed ? [] : props.entries;
  const queryKey = JSON.stringify([query.status, query.search, query.page]);
  const { current, opener, preview, close } = useRowPreview(
    props.failed ? null : entries,
    (entry) => entry.request.id,
    JSON.stringify([activeOrgId, queryKey]),
  );
  const navigation = useListNavigation();
  // The typed text and the chosen tab stay ahead of the URL while the read is
  // under way, so both react in the first frame.
  const [search, setSearch] = useState(query.search);
  const [status, setStatus] = useState(query.status);
  const shownSearch = navigation.busy ? search : query.search;
  const shownStatus = navigation.busy ? status : query.status;

  useRealtimeRouterRefresh({ tables: LIVE_TABLES });
  const callbackOverdue = useCallbackOverdue(entries.map((entry) => entry.request));
  const isOverdue = (entry: RequestListEntry) => callbackOverdue(entry.request, entry.callbackOverdue);

  const results: RegionState = props.failed
    ? { kind: 'failed', message: 'Die Anfragen konnten nicht geladen werden' }
    : entries.length
      ? {
          kind: 'ready',
          content: (
            <RequestListRows
              entries={entries}
              isOverdue={isOverdue}
              current={current}
              opener={opener}
              preview={preview}
            />
          ),
        }
      : emptyResults(props.hasAnyRequest, () => {
          setSearch('');
          setStatus('alle');
          navigation.navigate({ q: null, status: 'alle', page: null });
        });

  return (
    <RequestResults
      tabs={{
        value: shownStatus,
        onChange: (value) => {
          setSearch(shownSearch);
          setStatus(value);
          navigation.navigate({ status: value, page: 1 });
        },
      }}
      search={{
        value: shownSearch,
        onChange: (value) => {
          setStatus(shownStatus);
          setSearch(value);
          navigation.navigate({ q: value, page: 1 }, 250);
        },
      }}
      results={results}
      resetKey={queryKey}
      pagination={
        !props.failed && (
          <ListPagePager
            label={REQUEST_LIST.title}
            page={query.page}
            total={props.total}
            busy={navigation.busy}
            onPageChange={(page) => navigation.navigate({ page })}
          />
        )
      }
      detail={current && <RequestPreview entry={current} overdue={isOverdue(current)} onClose={close} />}
    />
  );
}
