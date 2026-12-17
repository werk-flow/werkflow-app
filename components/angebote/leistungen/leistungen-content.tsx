'use client';

import { useState, type ReactNode } from 'react';
import { Undo2 } from 'lucide-react';

import { PageActionButton, usePageAction } from '@/components/shared/page-action';
import { ListPagination } from '@/components/shared/list-pagination';
import { ListToolbar } from '@/components/shared/list-toolbar';
import { useBanner } from '@/components/ui/banner';
import { EmptyState } from '@/components/ui/empty-state';
import { RefreshButton } from '@/components/ui/refresh-button';
import { SearchInput } from '@/components/ui/search-input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useBusyIds } from '@/hooks/use-busy-id';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { describeFailure } from '@werkflow/copy/action-messages';
import type { ActionResult } from '@/lib/action-result';
import {
  addLeistungPrice,
  createLeistung,
  setLeistungArchived,
  updateLeistung,
} from '@/lib/price-catalog/actions';
import {
  leistungListViewSchema,
  type LeistungListQuery,
  type LeistungListView,
  type LeistungPage,
} from '@/lib/price-catalog/list-page';
import type { LeistungListEntry } from '@/lib/price-catalog/types';
import { ownWrites } from '@/lib/realtime/own-writes';
import { LeistungDialog, type LeistungDialogSubmit } from './leistung-dialog';
import {
  LEISTUNG_FAILURE_MESSAGES,
  leistungEditInput,
  leistungFieldsInput,
  leistungPriceInput,
  type LeistungPriceForm,
} from './leistung-form-state';
import { LeistungPriceDialog } from './leistung-price-dialog';
import { LeistungenCards, LeistungenTable, type LeistungRowActions } from './leistungen-table';

type OpenDialog = { kind: 'edit' | 'prices'; leistungId: string } | null;

/** The view switch, the search and the refresh; stacks on phones. */
function LeistungenToolbar({
  view,
  search,
  onViewChange,
  onSearchChange,
  count,
}: {
  view: LeistungListView;
  search: string;
  onViewChange: (view: LeistungListView) => void;
  onSearchChange: (search: string) => void;
  count: ReactNode;
}) {
  return (
    <ListToolbar
      filters={[
        <Select
          key="view"
          value={view}
          onValueChange={(value) => {
            const parsed = leistungListViewSchema.safeParse(value);
            if (parsed.success) onViewChange(parsed.data);
          }}
        >
          <SelectTrigger className="h-8 w-full sm:w-48" aria-label="Leistungen anzeigen">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="aktiv">Aktive Leistungen</SelectItem>
            <SelectItem value="archiviert">Archivierte</SelectItem>
          </SelectContent>
        </Select>,
      ]}
      search={
        <>
          <SearchInput
            wrapperClassName="min-w-0 flex-1 sm:max-w-xs"
            value={search}
            onValueChange={onSearchChange}
            className="h-8"
            placeholder="Nummer, Name, Beschreibung…"
            aria-label="Leistungen durchsuchen"
          />
          <RefreshButton label="Liste aktualisieren" />
        </>
      }
      count={count}
    />
  );
}

/**
 * The writes of the list. Each action revalidates the route, so its response
 * carries the new page; a changed row stays marked until those props land.
 * A change and an archive run through `ownWrites`, so their own Realtime echo
 * refreshes nothing; a new Leistung's or price's echo refreshes once more.
 */
function useLeistungWrites(entries: readonly LeistungListEntry[]) {
  const { showBanner } = useBanner();
  const settle = useSettleOnChange(entries);
  const { run: runBusy, isBusy } = useBusyIds();

  const settled = async (rowId: string, write: () => Promise<ActionResult>): Promise<ActionResult> => {
    const since = settle.markChange();
    const result = await write();
    if (result.success) void runBusy(rowId, () => settle(since));
    return result;
  };

  const submitDialog = async (submit: LeistungDialogSubmit): Promise<ActionResult> => {
    if (submit.mode === 'edit') {
      const input = leistungEditInput(submit.fields, submit.leistungId);
      const result = await settled(submit.leistungId, () => ownWrites.track(updateLeistung(input)));
      if (result.success)
        showBanner({ variant: 'success', message: `Leistung „${input.name.trim()}“ gespeichert.` });
      return result;
    }
    const fields = leistungFieldsInput(submit.fields);
    const result = await createLeistung({ ...fields, ...leistungPriceInput(submit.price) });
    if (result.success)
      showBanner({ variant: 'success', message: `Leistung „${fields.name.trim()}“ angelegt.` });
    return result;
  };

  const addPrice = async (leistungId: string, price: LeistungPriceForm): Promise<ActionResult> => {
    const result = await settled(leistungId, () =>
      addLeistungPrice({ leistungId, ...leistungPriceInput(price) }),
    );
    if (result.success) showBanner({ variant: 'success', message: 'Neuer Preis gespeichert.' });
    return result;
  };

  const setArchived = (entry: LeistungListEntry, archived: boolean): void => {
    void runBusy(entry.id, async () => {
      const since = settle.markChange();
      const result = await ownWrites
        .track(setLeistungArchived({ leistungId: entry.id, archived }))
        .catch(() => null);
      if (!result?.success) {
        const reason = result
          ? describeFailure(result.error, LEISTUNG_FAILURE_MESSAGES, 'Bitte versuche es erneut.')
          : 'Bitte versuche es erneut.';
        showBanner({ variant: 'error', message: `„${entry.name}“ konnte nicht geändert werden: ${reason}` });
        return;
      }
      showBanner({
        variant: 'success',
        message: archived ? `„${entry.name}“ archiviert.` : `„${entry.name}“ wiederhergestellt.`,
        actionLabel: 'Rückgängig',
        actionIcon: <Undo2 className="size-4" />,
        onAction: () => setArchived(entry, !archived),
      });
      await settle(since);
    });
  };

  return { submitDialog, addPrice, setArchived, isBusy };
}

/** The URL-owned view and search; the typed text and the chosen view stay ahead of the URL while the read is under way. */
function useLeistungenFilters(query: LeistungListQuery) {
  const navigation = useListNavigation();
  const [search, setSearch] = useState(query.search);
  const [view, setView] = useState(query.view);
  const shownSearch = navigation.busy ? search : query.search;
  const shownView = navigation.busy ? view : query.view;
  return {
    navigation,
    shownSearch,
    shownView,
    changeView: (value: LeistungListQuery['view']) => {
      setSearch(shownSearch);
      setView(value);
      navigation.navigate({ ansicht: value === 'aktiv' ? null : value, page: 1 });
    },
    changeSearch: (value: string) => {
      setView(shownView);
      setSearch(value);
      navigation.navigate({ q: value, page: 1 }, 250);
    },
    reset: () => {
      setSearch('');
      setView('aktiv');
      navigation.navigate({ q: null, ansicht: null, page: null });
    },
  };
}

/**
 * The server selects the page: view, search and count apply in the database
 * before the page boundary, and the URL owns that state.
 */
export function LeistungenContent({
  entries,
  total,
  hasAnyLeistung,
  priceDate,
  query,
}: LeistungPage & { query: LeistungListQuery }) {
  // Another session's new, changed, archived or newly priced Leistung reaches the page.
  useRealtimeRouterRefresh({
    tables: [
      'leistung_signals',
      // The page's access: a member who lost the office role or left reads it again.
      'organization_members',
      'employee_records',
      'personnel_access_lifecycles',
      'personnel_onboarding_requirements',
    ],
  });
  const filters = useLeistungenFilters(query);
  const { navigation } = filters;
  const [openDialog, setOpenDialog] = useState<OpenDialog>(null);
  const writes = useLeistungWrites(entries);
  const actions: LeistungRowActions = {
    onOpenPrices: (entry) => setOpenDialog({ kind: 'prices', leistungId: entry.id }),
    onEdit: (entry) => setOpenDialog({ kind: 'edit', leistungId: entry.id }),
    onSetArchived: writes.setArchived,
    isBusy: writes.isBusy,
  };

  return (
    <>
      <LeistungenToolbar
        view={filters.shownView}
        search={filters.shownSearch}
        onViewChange={filters.changeView}
        onSearchChange={filters.changeSearch}
        count={
          <span>
            {total} {total === 1 ? 'Leistung' : 'Leistungen'}
          </span>
        }
      />
      {entries.length === 0 ? (
        <LeistungenEmpty hasAnyLeistung={hasAnyLeistung} query={query} onReset={filters.reset} />
      ) : (
        <>
          <LeistungenCards entries={entries} actions={actions} />
          <LeistungenTable entries={entries} actions={actions} />
        </>
      )}
      <ListPagination
        label="Leistungen"
        page={query.page}
        total={total}
        busy={navigation.busy}
        onPageChange={(page) => navigation.navigate({ page })}
      />
      <LeistungDialogs
        openDialog={openDialog}
        entries={entries}
        priceDate={priceDate}
        writes={writes}
        onClose={() => setOpenDialog(null)}
      />
    </>
  );
}

/** The create dialog the header button opens, and the edit or price dialog of one row. */
function LeistungDialogs({
  openDialog,
  entries,
  priceDate,
  writes,
  onClose,
}: {
  openDialog: OpenDialog;
  entries: readonly LeistungListEntry[];
  priceDate: string;
  writes: Pick<ReturnType<typeof useLeistungWrites>, 'submitDialog' | 'addPrice'>;
  onClose: () => void;
}) {
  const createDialog = usePageAction();
  const entry = openDialog ? entries.find((candidate) => candidate.id === openDialog.leistungId) : undefined;
  return (
    <>
      {createDialog.open && (
        <LeistungDialog
          entry={null}
          onClose={() => createDialog.setOpen(false)}
          onSubmit={writes.submitDialog}
        />
      )}
      {openDialog?.kind === 'edit' && entry && (
        <LeistungDialog entry={entry} onClose={onClose} onSubmit={writes.submitDialog} />
      )}
      {openDialog?.kind === 'prices' && entry && (
        <LeistungPriceDialog
          entry={entry}
          priceDate={priceDate}
          onClose={onClose}
          onAddPrice={writes.addPrice}
        />
      )}
    </>
  );
}

function LeistungenEmpty({
  hasAnyLeistung,
  query,
  onReset,
}: {
  hasAnyLeistung: boolean;
  query: LeistungListQuery;
  onReset: () => void;
}) {
  if (!hasAnyLeistung) {
    return (
      <EmptyState
        title="Noch keine Leistungen"
        reason="Leistungen sind die Preise für Arbeitszeit, Anfahrt und Pauschalen in deinen Angeboten."
        action={<PageActionButton variant="outline">Erste Leistung anlegen</PageActionButton>}
      />
    );
  }
  const archiveOnly = query.view === 'archiviert' && !query.search;
  return (
    <EmptyState
      title="Keine Leistungen gefunden"
      reason={
        archiveOnly ? 'Du hast noch keine Leistung archiviert.' : 'Zu Suche und Ansicht passt keine Leistung.'
      }
      resetLabel={archiveOnly ? 'Aktive Leistungen zeigen' : undefined}
      onReset={onReset}
    />
  );
}
