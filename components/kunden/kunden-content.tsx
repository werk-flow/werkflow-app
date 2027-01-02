'use client';

import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  useMemo,
  type ReactNode,
  type RefObject,
} from 'react';

import { useBanner } from '@/components/ui/banner';
import { ListPage, ListPagePager } from '@/components/shared/list-page';
import { PageActionProvider, usePageAction } from '@/components/shared/page-action';
import { StaleRegion } from '@/components/shared/stale-region';
import { useListNavigation } from '@/hooks/use-list-navigation';
import type { RowPreview } from '@/components/shared/list-preview';
import { CUSTOMER_PRIMARY, CustomerResults } from './clients-table-frame';
import { ClientsEmptyState, ClientsTable } from './clients-table';
import { clientCreations, CreateClientDialog } from './create-client-dialog';
import { CLIENT_PLACEMENT } from './list-placements';
import type { ClientRowActions } from './client-actions-menu';
import {
  CLIENT_RESTORE_ERROR_MESSAGES,
  ClientRemovalDialog,
  type ClientRemoval,
} from './client-removal-dialog';
import { useBusyIds } from '@/hooks/use-busy-id';
import { useOptimisticChannel } from '@/hooks/use-optimistic-channel';
import { useOptimisticList } from '@/hooks/use-optimistic-list';
import { useLiveView, type LiveViewState } from '@/hooks/use-live-view';
import { fetchCustomerPage, type CustomerListItem, type CustomerListView } from '@/lib/clients/list-page';
import { UsableContent } from '@/components/shared/usable-content';
import { describeFailure } from '@werkflow/copy/action-messages';
import { restoreClient } from '@/lib/clients/actions';
import type { Client } from '@/lib/jobs/types';
import { useCustomerPreview, type PreviewedCustomers } from './use-customer-preview';

interface KundenContentProps {
  organizationId: string;
  /** Organization, caller and role identity of the rendered scope. */
  scopeKey: string;
  snapshot: { clients: CustomerListItem[] | null; total: number };
  page: number;
  searchQuery: string;
  /** Active customers, or only the archived ones. */
  view: CustomerListView;
}

const getClientId = (client: CustomerListItem) => client.id;
// The server orders by name; the optimistic row lands where the real one will.

/** Keeps the last good rows on a failed refresh, never across queries or scopes. */
function useLastGoodPage(snapshot: KundenContentProps['snapshot'], key: string) {
  const initial = { key, source: snapshot, ...snapshot, refreshFailed: false };
  const [current, setCurrent] = useState(initial);
  if (current.key !== key || (!current.clients && snapshot.clients)) setCurrent(initial);
  else if (!snapshot.clients && current.source !== snapshot)
    setCurrent({ ...current, source: snapshot, refreshFailed: true });
  return [current, setCurrent] as const;
}

/**
 * The tabs, the search and the pager outlive the keyed rows below. Each
 * committed view, page or search remounts the rows so live and optimistic
 * state cannot cross scopes; a remount must not take the focus from a tab or
 * drop a keystroke typed during the round trip or the 250 ms navigation timer.
 */
export function KundenContent(props: KundenContentProps) {
  const { scopeKey, page, searchQuery, view } = props;
  const navigation = useListNavigation();
  const [search, setSearch] = useState(searchQuery);
  const [shownView, setShownView] = useState(view);
  const replaceRows = useRef<LiveViewState<KundenLivePage>['replace']>(null);
  const onChange = (value: string) => {
    setShownView(navigation.busy ? shownView : view);
    setSearch(value);
    navigation.navigate({ q: value, page: 1 }, 250);
  };
  const onViewChange = (value: CustomerListView) => {
    setSearch(navigation.busy ? search : searchQuery);
    setShownView(value);
    navigation.navigate({ ansicht: value === 'aktiv' ? null : value, page: 1 });
  };
  const key = `${scopeKey}:${view}:${page}:${searchQuery}`;
  const [current, setCurrent] = useLastGoodPage(props.snapshot, key);
  const { clients, total } = current;
  const { preview, detail, onListed } = useCustomerPreview(clients, key, view === 'archiviert');
  return (
    <KundenFrame
      summary={
        clients !== null && (
          <span className="text-sm">
            {total} {total === 1 ? 'Kunde' : 'Kunden'}
          </span>
        )
      }
    >
      <CustomerResults
        tabs={{ value: navigation.busy ? shownView : view, onChange: onViewChange }}
        search={{
          value: navigation.busy ? search : searchQuery,
          onChange,
          pending: navigation.busy,
          ...(clients && { onRefresh: async () => replaceRows.current?.() }),
        }}
        resetKey={key}
        results={
          clients
            ? {
                kind: 'ready',
                content: (
                  <KundenList
                    data={{
                      ...props,
                      clients,
                      onCommit: (next) => setCurrent({ ...current, ...next, refreshFailed: false }),
                      refreshFailed: current.refreshFailed,
                      scope: key,
                    }}
                    preview={preview}
                    onListed={onListed}
                    replaceRows={replaceRows}
                    onResetSearch={() => onChange('')}
                  />
                ),
              }
            : { kind: 'failed', message: 'Kunden konnten nicht geladen werden' }
        }
        detail={detail}
        pagination={
          clients && (
            <ListPagePager
              label="Kunden"
              page={page}
              total={total}
              busy={navigation.busy}
              onPageChange={(nextPage) => navigation.navigate({ page: nextPage })}
            />
          )
        }
      />
    </KundenFrame>
  );
}

type LoadedProps = KundenContentProps & {
  clients: CustomerListItem[];
  /** The rows and the count of the last good read, which the pager shows. */
  onCommit: (page: { clients: CustomerListItem[]; total: number }) => void;
  refreshFailed: boolean;
  /** The view, page and search these rows belong to. */
  scope: string;
};

/** The live page read plus the creations a read started after their save has settled. */
type KundenLivePage = { clients: CustomerListItem[]; settledCreations: string[] };

/** The live page read, refreshed by a same-page route snapshot. */
function useKundenLivePage({
  organizationId,
  clients: initialClients,
  snapshot,
  page,
  onCommit,
  searchQuery,
  view,
}: LoadedProps) {
  const confirmedCreations = useRef(new Set<string>());
  const live = useLiveView<KundenLivePage>({
    // A search shows the Anlagen of the Einsatzorte it found.
    tables: searchQuery
      ? ['clients', 'client_contacts', 'client_sites', 'client_site_roles', 'installed_equipment']
      : ['clients', 'client_contacts', 'client_sites', 'client_site_roles'],
    initialData: { clients: initialClients, settledCreations: [] },
    read: async ({ signal }) => {
      const settledCreations = [...confirmedCreations.current];
      const data = await fetchCustomerPage({ organizationId, page, search: searchQuery, view }, signal);
      return {
        ok: true,
        data: { clients: data.clients, settledCreations },
        onCommit: () => onCommit({ clients: data.clients, total: data.total }),
      };
    },
  });
  // A same-page Server Action refresh is another invalidation. Read current
  // data instead of letting a late route snapshot overwrite a newer live read.
  const previousSnapshot = useRef(snapshot);
  const { refresh, invalidate } = live;
  useEffect(() => {
    if (previousSnapshot.current === snapshot) return;
    previousSnapshot.current = snapshot;
    if (snapshot.clients) void refresh();
    else invalidate();
  }, [snapshot, refresh, invalidate]);
  return { live, confirmedCreations };
}

/** The optimistic list with the creations the header dialog publishes. */
function useKundenOptimisticClients(
  organizationId: string,
  /** A new customer is active: the archived view never shows it. */
  showsCreations: boolean,
  clients: CustomerListItem[],
  live: LiveViewState<KundenLivePage>,
  confirmedCreations: RefObject<Set<string>>,
) {
  const { refresh } = live;
  const list = useOptimisticList({
    items: clients,
    getId: getClientId,
    placement: CLIENT_PLACEMENT,
  });
  const { insert, commit, revert, discard } = list;
  const { invalidate } = live;
  const insertCreation = useCallback(
    (tempId: string, draft: Client) => {
      invalidate();
      if (showsCreations) insert(tempId, draft);
    },
    [invalidate, insert, showsCreations],
  );
  const commitCreation = useCallback(
    (tempId: string, client: Client) => {
      // A create started before an organization switch can finish afterward.
      if (client.organizationId !== organizationId) {
        discard(tempId);
        return;
      }
      // The archived view never inserted the new, active customer.
      if (!showsCreations) {
        void refresh();
        return;
      }
      confirmedCreations.current.add(client.id);
      commit(tempId, client);
      void refresh();
    },
    [commit, refresh, organizationId, discard, confirmedCreations, showsCreations],
  );
  const revertCreation = useCallback(
    (tempId: string | readonly string[], revertMessage: string, show: (message: string) => void) => {
      revert(tempId, revertMessage, show);
      void refresh();
    },
    [revert, refresh],
  );
  useOptimisticChannel(clientCreations, {
    insert: insertCreation,
    commit: commitCreation,
    revert: revertCreation,
  });
  // Only a successfully committed read started after the save can settle an
  // insertion outside this page/search. Failed or superseded reads cannot.
  useEffect(() => {
    for (const id of live.data?.settledCreations ?? []) {
      confirmedCreations.current.delete(id);
      discard(id);
    }
  }, [live.data, discard, confirmedCreations]);
  return list;
}

const REMOVAL_DONE: Record<ClientRemoval, string> = { archive: 'archiviert', delete: 'gelöscht' };

type RemovalTarget = { client: Client; removal: ClientRemoval };

/**
 * The row actions of the list and its one archive or delete dialog: an
 * archived or deleted customer leaves the list once the dialog's save is
 * confirmed; a restored one leaves the archived view at once and comes back
 * with the error on failure.
 */
function useKundenRowActions(
  list: ReturnType<typeof useOptimisticList<CustomerListItem>>,
  view: CustomerListView,
  live: Pick<LiveViewState<KundenLivePage>, 'invalidate' | 'refresh'>,
  onSaved: (clientId: string) => void,
  showBanner: ReturnType<typeof useBanner>['showBanner'],
) {
  const { remove, revert } = list;
  const { invalidate, refresh } = live;
  const [removalTarget, setRemovalTarget] = useState<RemovalTarget | null>(null);
  const onRemoved = useCallback(
    async (client: Client, removal: ClientRemoval) => {
      invalidate();
      remove(client.id);
      showBanner({ variant: 'success', message: `Kunde „${client.name}“ wurde ${REMOVAL_DONE[removal]}.` });
      setRemovalTarget(null);
      await refresh();
    },
    [invalidate, remove, refresh, showBanner],
  );
  const onRequestRemoval = useCallback(
    (client: Client, removal: ClientRemoval) => setRemovalTarget({ client, removal }),
    [],
  );
  const onRestore = useCallback(
    async (client: Client) => {
      invalidate();
      remove(client.id);
      const result = await restoreClient(client.id).catch(() => null);
      if (!result?.success) {
        const retryHint = 'Bitte versuche es erneut.';
        const reason = result
          ? describeFailure(result.error, CLIENT_RESTORE_ERROR_MESSAGES, retryHint)
          : retryHint;
        revert(
          client.id,
          `Kunde „${client.name}“ konnte nicht wiederhergestellt werden: ${reason}`,
          (message) => showBanner({ variant: 'error', message }),
        );
      } else {
        showBanner({ variant: 'success', message: `Kunde „${client.name}“ wurde wiederhergestellt.` });
      }
      await refresh();
    },
    [invalidate, remove, revert, refresh, showBanner],
  );
  const actions = useMemo<ClientRowActions>(
    () => ({
      isArchivedView: view === 'archiviert',
      onSaved,
      onRequestRemoval,
      onRestore,
    }),
    [view, onSaved, onRequestRemoval, onRestore],
  );
  return { actions, removalTarget, closeRemoval: () => setRemovalTarget(null), onRemoved };
}

/** The create dialog outlives the search and page it was opened from. */
export function KundenActions({ children }: { children: ReactNode }) {
  return (
    <PageActionProvider>
      <CustomerCreate />
      {children}
    </PageActionProvider>
  );
}

function CustomerCreate() {
  const { open, setOpen } = usePageAction();
  return <CreateClientDialog open={open} onOpenChange={setOpen} />;
}

export function KundenFrame({ children, summary }: { children: ReactNode; summary: ReactNode }) {
  const { setOpen } = usePageAction();
  return (
    <ListPage
      title="Kunden"
      primary={{ ...CUSTOMER_PRIMARY, kind: 'action', onClick: () => setOpen(true) }}
      summary={summary}
    >
      {children}
    </ListPage>
  );
}

function KundenList({
  data,
  preview,
  onListed,
  replaceRows,
  onResetSearch,
}: {
  data: LoadedProps;
  preview: RowPreview<CustomerListItem>;
  /** What stands in the list now, for the preview beside it. */
  onListed: (listed: PreviewedCustomers) => void;
  /** The refresh button outlives these rows; it reads through the instance on screen. */
  replaceRows: RefObject<LiveViewState<KundenLivePage>['replace'] | null>;
  onResetSearch: () => void;
}) {
  const { organizationId, clients: initialClients, searchQuery, view } = data;
  const { showBanner } = useBanner();
  const { live, confirmedCreations } = useKundenLivePage(data);
  const { refresh, replace } = live;
  useImperativeHandle(replaceRows, () => replace, [replace]);
  const clients = live.data?.clients ?? initialClients;
  const list = useKundenOptimisticClients(
    organizationId,
    view === 'aktiv',
    clients,
    live,
    confirmedCreations,
  );
  const { run: runBusy, isBusy } = useBusyIds();
  const filteredRows = list.items;

  // Keep the edited row marked until its authoritative read finishes.
  const handleClientSaved = useCallback(
    (clientId: string) => {
      void runBusy(clientId, refresh);
    },
    [runBusy, refresh],
  );
  const rowActions = useKundenRowActions(list, view, live, handleClientSaved, showBanner);
  const { removalTarget } = rowActions;
  const stale = data.refreshFailed || live.isStale;
  // A removed customer leaves the preview with its row, and a new one enters once the server has it.
  useEffect(() => {
    const visible = new Set(filteredRows.map(({ item }) => item.id));
    onListed({
      scope: data.scope,
      clients: clients.filter((client) => visible.has(client.id)),
      stale,
      onRetry: replace,
    });
  }, [onListed, data.scope, clients, filteredRows, stale, replace]);

  return (
    <UsableContent name="kunden" count={filteredRows.length}>
      <StaleRegion
        stale={stale}
        onRetry={replace}
        notice="Die Kundenliste konnte nicht aktualisiert werden. Bitte versuche es erneut."
      >
        {filteredRows.length ? (
          <ClientsTable rows={filteredRows} isBusy={isBusy} actions={rowActions.actions} preview={preview} />
        ) : (
          <ClientsEmptyState
            isArchivedView={view === 'archiviert'}
            isFiltered={searchQuery.trim() !== ''}
            onResetSearch={onResetSearch}
          />
        )}
      </StaleRegion>
      {removalTarget && (
        <ClientRemovalDialog
          key={removalTarget.client.id}
          client={removalTarget.client}
          isArchived={view === 'archiviert'}
          removal={removalTarget.removal}
          onClose={rowActions.closeRemoval}
          onRemoved={(done) => rowActions.onRemoved(removalTarget.client, done)}
        />
      )}
    </UsableContent>
  );
}
