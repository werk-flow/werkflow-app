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

/**
 * The writes of the list. Each action revalidates the route, so its response
 * carries the new page; a changed row stays marked until those props land.
 */
function usePackageWrites(entries: readonly PackageListEntry[]) {
  const { showBanner } = useBanner();
  const settle = useSettleOnChange(entries);
  const { run: runBusy, isBusy } = useBusyIds();

  const save = async (input: SavePackageInput): Promise<ActionResult> => {
    const since = settle.markChange();
    const result = await savePackage(input);
    if (!result.success) return result;
    if (input.packageId) {
      const packageId = input.packageId;
      void runBusy(packageId, () => settle(since));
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
      const result = await setPackageArchived({ packageId: entry.id, archived }).catch(() => null);
      if (!result?.success) {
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

  return { save, setArchived, isBusy };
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
  const writes = usePackageWrites(entries);
  const createDialog = usePageAction();
  const editing = entries.find((entry) => entry.id === editingId);
  const actions: PackageRowActions = {
    onEdit: (entry) => setEditingId(entry.id),
    onSetArchived: writes.setArchived,
    isBusy: writes.isBusy,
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
          {total} {total === 1 ? 'Leistungspaket' : 'Leistungspakete'}
        </p>
      </div>
      {entries.length === 0 ? (
        <PackagesEmpty hasAnyPackage={hasAnyPackage} query={query} />
      ) : (
        <>
          <PackagesCards entries={entries} actions={actions} />
          <PackagesTable entries={entries} actions={actions} />
        </>
      )}
      <ListPagination
        label="Leistungspakete"
        page={query.page}
        total={total}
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
