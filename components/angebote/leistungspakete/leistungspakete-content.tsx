'use client';

import { useState } from 'react';
import { Package, Undo2 } from 'lucide-react';

import { usePageAction } from '@/components/shared/page-action';
import { ListPagination } from '@/components/shared/list-pagination';
import { useBanner } from '@/components/ui/banner';
import { EmptyState } from '@/components/ui/empty-state';
import { RefreshButton } from '@/components/ui/refresh-button';
import { SearchInput } from '@/components/ui/search-input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useOptimisticList } from '@/hooks/use-optimistic-list';
import { useBusyIds } from '@/hooks/use-busy-id';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { describeFailure } from '@/lib/action-messages';
import type { ActionResult } from '@/lib/action-result';
import type { SavePackageInput } from '@/lib/price-catalog/action-schemas';
import {
  leistungListViewSchema,
  type LeistungListQuery,
  type LeistungListView,
} from '@/lib/price-catalog/list-page';
import { savePackage, setPackageArchived } from '@/lib/price-catalog/package-actions';
import { PACKAGE_FAILURE_MESSAGES } from '@/lib/price-catalog/package-form';
import type { PackagePage } from '@/lib/price-catalog/package-reads';
import type { PackageListEntry } from '@/lib/price-catalog/packages';
import { PackageDialog } from './leistungspaket-dialog';
import { PackagesCards, PackagesTable, type PackageRowActions } from './leistungspakete-table';

/** The view switch, the search and the refresh; stacks on phones. */
function PackagesToolbar({
  view,
  search,
  onViewChange,
  onSearchChange,
}: {
  view: LeistungListView;
  search: string;
  onViewChange: (view: LeistungListView) => void;
  onSearchChange: (search: string) => void;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <Select
        value={view}
        onValueChange={(value) => {
          const parsed = leistungListViewSchema.safeParse(value);
          if (parsed.success) onViewChange(parsed.data);
        }}
      >
        <SelectTrigger className="h-8 w-full sm:w-48" aria-label="Leistungspakete anzeigen">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="aktiv">Aktive Pakete</SelectItem>
          <SelectItem value="archiviert">Archivierte</SelectItem>
        </SelectContent>
      </Select>
      <div className="flex min-w-0 items-center gap-2 sm:flex-1 sm:justify-end">
        <SearchInput
          wrapperClassName="min-w-0 flex-1 sm:max-w-xs"
          value={search}
          onValueChange={onSearchChange}
          className="h-8"
          placeholder="Name…"
          aria-label="Leistungspakete durchsuchen"
        />
        <RefreshButton label="Liste aktualisieren" />
      </div>
    </div>
  );
}

/** Catalog labels come from the last read until the new version is read. */
function projectedPackageLines(entry: PackageListEntry, input: SavePackageInput): PackageListEntry['lines'] {
  return input.lines.map((line) => {
    if (line.kind === 'free') return { ...line, entryId: null, number: null, archived: false };
    const entryId = line.kind === 'article' ? line.articleId : line.leistungId;
    const known = entry.lines.find((current) => current.kind === line.kind && current.entryId === entryId);
    return {
      kind: line.kind,
      entryId,
      number: known?.number ?? null,
      name: known?.name ?? (line.kind === 'article' ? 'Artikel' : 'Leistung'),
      description: '',
      unit: known?.unit ?? '',
      quantity: line.quantity,
      unitPriceCents: null,
      taxRateBasisPoints: null,
      archived: known?.archived ?? false,
    };
  });
}

/**
 * The writes of the list. Each action revalidates the route, so its response
 * carries the new page; a changed row stays marked until those props land.
 */
function usePackageWrites(entries: readonly PackageListEntry[], view: LeistungListView) {
  const { showBanner } = useBanner();
  const settle = useSettleOnChange(entries);
  const list = useOptimisticList({ items: entries, getId: (entry) => entry.id });
  const [previousEntries, setPreviousEntries] = useState(entries);
  if (previousEntries !== entries) {
    setPreviousEntries(entries);
    // Immutable versions confirm an edit despite newly allocated line objects.
    // A row absent from the next page also confirms that it left this view.
    for (const previous of previousEntries) {
      if (!list.isOptimistic(previous.id)) continue;
      const confirmed = entries.find((entry) => entry.id === previous.id);
      const echo = list.items.find(({ item }) => item.id === previous.id)?.item;
      if (!confirmed || (echo && confirmed.version >= echo.version && confirmed.archived === echo.archived)) {
        list.rollback(previous.id);
      }
    }
  }
  const { run: runBusy, isBusy } = useBusyIds();

  const save = async (input: SavePackageInput): Promise<ActionResult> => {
    const since = settle.markChange();
    const previous = entries.find((entry) => entry.id === input.packageId);
    if (previous)
      list.update(previous.id, {
        ...previous,
        name: input.name.trim(),
        version: input.expectedVersion + 1,
        lines: projectedPackageLines(previous, input),
      });
    const result = await savePackage(input).catch((): { success: false; error: string } => ({
      success: false,
      error: 'save_failed',
    }));
    if (!result.success) {
      if (previous) list.rollback(previous.id);
      return result;
    }
    if (input.packageId) {
      const packageId = input.packageId;
      void runBusy(packageId, async () => {
        await settle(since);
      });
    }
    showBanner({
      variant: 'success',
      message: input.packageId
        ? `„${input.name.trim()}“ als Fassung ${String(result.version)} gespeichert.`
        : `Leistungspaket „${input.name.trim()}“ angelegt.`,
    });
    return result;
  };

  const setArchived = (entry: PackageListEntry, archived: boolean): void => {
    void runBusy(entry.id, async () => {
      const since = settle.markChange();
      if (archived === (view === 'archiviert')) list.insert(entry.id, { ...entry, archived });
      else list.remove(entry.id);
      const result = await setPackageArchived({ packageId: entry.id, archived }).catch(() => null);
      if (!result?.success) {
        list.rollback(entry.id);
        const reason = result
          ? describeFailure(result.error, PACKAGE_FAILURE_MESSAGES, 'Bitte versuche es erneut.')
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

  return { save, setArchived, isBusy: (id: string) => isBusy(id) || list.isOptimistic(id), list };
}

/**
 * The server selects the page: view, search and count apply in the database
 * before the page boundary, and the URL owns that state.
 */
export function PackagesContent({
  entries,
  total,
  hasAnyPackage,
  query,
}: PackagePage & { query: LeistungListQuery }) {
  const navigation = useListNavigation();
  // The typed text and the chosen view stay ahead of the URL while the read is under way.
  const [search, setSearch] = useState(query.search);
  const [view, setView] = useState(query.view);
  const shownSearch = navigation.busy ? search : query.search;
  const shownView = navigation.busy ? view : query.view;
  const [editingId, setEditingId] = useState<string | null>(null);
  const writes = usePackageWrites(entries, query.view);
  const visibleEntries = writes.list.items.map(({ item }) => item);
  const shownTotal = total + visibleEntries.length - entries.length;
  const createDialog = usePageAction();
  const editing = entries.find((entry) => entry.id === editingId);
  const actions: PackageRowActions = {
    onEdit: (entry) => setEditingId(entry.id),
    onSetArchived: writes.setArchived,
    isBusy: writes.isBusy,
    isOptimistic: writes.list.isOptimistic,
  };

  return (
    <>
      <div className="mb-4 flex flex-col gap-3">
        <PackagesToolbar
          view={shownView}
          search={shownSearch}
          onViewChange={(value) => {
            setSearch(shownSearch);
            setView(value);
            navigation.navigate({ ansicht: value === 'aktiv' ? null : value, page: 1 });
          }}
          onSearchChange={(value) => {
            setView(shownView);
            setSearch(value);
            navigation.navigate({ q: value, page: 1 }, 250);
          }}
        />
        <p className="text-sm text-muted-foreground">
          {shownTotal} {shownTotal === 1 ? 'Leistungspaket' : 'Leistungspakete'}
        </p>
      </div>
      {visibleEntries.length === 0 ? (
        <PackagesEmpty hasAnyPackage={hasAnyPackage} query={query} />
      ) : (
        <>
          <PackagesCards entries={visibleEntries} actions={actions} />
          <PackagesTable entries={visibleEntries} actions={actions} />
        </>
      )}
      <ListPagination
        label="Leistungspakete"
        page={query.page}
        total={shownTotal}
        busy={navigation.busy}
        onPageChange={(page) => navigation.navigate({ page })}
      />
      {createDialog.open && (
        <PackageDialog entry={null} onClose={() => createDialog.setOpen(false)} onSave={writes.save} />
      )}
      {editing && <PackageDialog entry={editing} onClose={() => setEditingId(null)} onSave={writes.save} />}
    </>
  );
}

function PackagesEmpty({ hasAnyPackage, query }: { hasAnyPackage: boolean; query: LeistungListQuery }) {
  if (!hasAnyPackage) {
    return (
      <EmptyState
        icon={Package}
        title="Noch keine Leistungspakete"
        description="Fasse wiederkehrende Leistungen, Artikel und Pauschalen, zum Beispiel für eine Heizungswartung, über „Leistungspaket anlegen“ zusammen."
      />
    );
  }
  return (
    <EmptyState
      icon={Package}
      title="Keine Leistungspakete gefunden"
      description={
        query.view === 'archiviert' && !query.search
          ? 'Es gibt kein archiviertes Leistungspaket.'
          : 'Zu der Suche gibt es kein Leistungspaket. Ändere die Suche oder die Ansicht.'
      }
    />
  );
}
