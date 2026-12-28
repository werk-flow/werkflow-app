'use client';

import { useState } from 'react';
import { Undo2 } from 'lucide-react';

import { ANGEBOTE_CATALOGS } from '@/components/angebote/angebote-subpages';
import { catalogArchiveFilter, catalogUrl } from '@/components/angebote/catalog-archive-filter';
import { catalogEmpty } from '@/components/angebote/catalog-empty';
import { CatalogList, useCatalogRead } from '@/components/angebote/catalog-list';
import { EditableCatalogRows } from '@/components/angebote/catalog-rows';
import { useNarrowing } from '@/components/angebote/use-narrowing';
import { useRowPreview } from '@/components/shared/list-preview';
import type { RetryStale } from '@/components/dokumente/stale-record-guard';
import type { ArchivableRowActions } from '@/components/shared/archivable-row';
import { usePageAction } from '@/components/shared/page-action';
import type { RegionState } from '@/components/shared/section';
import { useBanner } from '@/components/ui/banner';
import { useOptimisticList } from '@/hooks/use-optimistic-list';
import { useBusyIds } from '@/hooks/use-busy-id';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { describeFailure } from '@werkflow/copy/action-messages';
import type { ActionFailure } from '@/lib/action-result';
import type { SavePackageInput } from '@/lib/price-catalog/action-schemas';
import type { LeistungListQuery, LeistungListView } from '@/lib/price-catalog/list-page';
import { savePackage, setPackageArchived } from '@/lib/price-catalog/package-actions';
import { PACKAGE_FAILURE_MESSAGES, PACKAGE_SAVE_FAILED } from '@/lib/price-catalog/package-form';
import type { PackagePage } from '@/lib/price-catalog/package-reads';
import type { PackageListEntry } from '@/lib/price-catalog/packages';
import { PACKAGE_PLACEMENT } from '../list-placements';
import { PackageDialog } from './leistungspaket-dialog';
import { PackageListPreview } from './leistungspaket-list-preview';
import { PACKAGE_COLUMNS } from './leistungspakete-columns';
import { PackagePhoneRow, PackageTableRow } from './leistungspakete-table';

const { views } = ANGEBOTE_CATALOGS.packages;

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
  const list = useOptimisticList({
    items: entries,
    getId: (entry) => entry.id,
    placement: PACKAGE_PLACEMENT,
  });
  const { run: runBusy, isBusy } = useBusyIds();

  /** Saves and answers null, or the refusal's sentence for the dialog after the row went back. */
  const save = async (input: SavePackageInput): Promise<string | null> => {
    const since = settle.markChange();
    const previous = entries.find((entry) => entry.id === input.packageId);
    if (previous)
      list.update(previous.id, {
        ...previous,
        name: input.name.trim(),
        version: input.expectedVersion + 1,
        lines: projectedPackageLines(previous, input),
      });
    const result = await savePackage(input).catch(
      (): ActionFailure<'save_failed'> => ({
        success: false,
        error: 'save_failed',
      }),
    );
    if (!result.success) {
      let refusal = describeFailure(result.error, PACKAGE_FAILURE_MESSAGES, PACKAGE_SAVE_FAILED);
      if (previous)
        list.revert(previous.id, refusal, (message) => {
          refusal = message;
        });
      return refusal;
    }
    if (input.packageId) {
      const packageId = input.packageId;
      list.settle(packageId);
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
    return null;
  };

  const setArchived = (entry: PackageListEntry, archived: boolean): void => {
    void runBusy(entry.id, async () => {
      const since = settle.markChange();
      if (archived === (view === 'archiviert')) list.insert(entry.id, { ...entry, archived });
      else list.remove(entry.id);
      const result = await setPackageArchived({ packageId: entry.id, archived }).catch(() => null);
      if (!result?.success) {
        const reason = result
          ? describeFailure(result.error, PACKAGE_FAILURE_MESSAGES, 'Bitte versuche es erneut.')
          : 'Bitte versuche es erneut.';
        list.revert(entry.id, `„${entry.name}“ konnte nicht geändert werden: ${reason}`, (message) =>
          showBanner({ variant: 'error', message }),
        );
        return;
      }
      list.settle(entry.id);
      showBanner({
        variant: 'success',
        message: archived ? `„${entry.name}“ archiviert.` : `„${entry.name}“ wiederhergestellt.`,
        actionLabel: 'Rückgängig',
        actionIcon: <Undo2 size={16} />,
        onAction: () => setArchived(entry, !archived),
      });
      await settle(since);
    });
  };

  return { save, setArchived, isBusy: (id: string) => isBusy(id) || list.isOptimistic(id), list };
}

const EMPTY = {
  first: {
    title: 'Noch keine Leistungspakete',
    reason:
      'Ein Paket fasst Leistungen, Artikel und Pauschalen zusammen, die oft gemeinsam ins Angebot kommen, zum Beispiel für eine Heizungswartung.',
    action: 'Erstes Leistungspaket anlegen',
  },
  unmatched: {
    title: 'Keine Leistungspakete gefunden',
    reason: 'Zu Suche und Ansicht passt kein Leistungspaket.',
  },
  archive: { reason: 'Du hast noch kein Leistungspaket archiviert.', resetLabel: 'Aktive Pakete zeigen' },
};

const NO_ENTRIES: PackagePage['entries'] = [];

/**
 * The server selects the page: view, search and count apply in the database before the page boundary,
 * and the URL owns that state. `page` is null when the read failed.
 */
export function PackagesContent({
  page: read,
  query,
}: {
  page: PackagePage | null;
  query: LeistungListQuery;
}) {
  const { scope, page, stale, retryStale } = useCatalogRead(read, query);
  const entries = page?.entries ?? NO_ENTRIES;
  const { navigation, shown, narrow } = useNarrowing(query, catalogUrl);
  const [editingId, setEditingId] = useState<string | null>(null);
  const writes = usePackageWrites(entries, query.view);
  const visible = writes.list.items.map(({ item }) => item);
  const total = page && page.total + visible.length - entries.length;
  const preview = useRowPreview(page && visible, (entry) => entry.id, scope);
  const actions: ArchivableRowActions<PackageListEntry> = {
    onEdit: (entry) => setEditingId(entry.id),
    onSetArchived: writes.setArchived,
    isBusy: writes.isBusy,
  };
  const filters = [catalogArchiveFilter({ views, view: shown.view, onChange: (view) => narrow({ view }) })];
  const results: RegionState = !page
    ? { kind: 'failed', message: 'Leistungspakete konnten nicht geladen werden' }
    : visible.length > 0
      ? {
          kind: 'ready',
          content: (
            <EditableCatalogRows
              entries={visible}
              actions={actions}
              isOptimistic={writes.list.isOptimistic}
              preview={preview}
              columns={PACKAGE_COLUMNS}
              PhoneRow={PackagePhoneRow}
              TableRow={PackageTableRow}
            />
          ),
        }
      : catalogEmpty({
          ...EMPTY,
          hasAny: page.hasAnyPackage,
          archiveOnly: query.view === 'archiviert' && !query.search,
          onReset: () => narrow({ search: '', view: 'aktiv' }),
        });

  return (
    <CatalogList
      copy={ANGEBOTE_CATALOGS.packages}
      noun="Leistungspaket"
      stale={stale}
      total={total}
      page={query.page}
      navigation={navigation}
      search={shown.search}
      onSearchChange={(search) => narrow({ search }, 250)}
      filters={filters}
      results={results}
      detail={
        preview.current && (
          <PackageListPreview entry={preview.current} onEdit={actions.onEdit} onClose={preview.close} />
        )
      }
    >
      {page && (
        <PackageDialogs
          retryStale={retryStale}
          editing={entries.find((entry) => entry.id === editingId)}
          onClose={() => setEditingId(null)}
          onSave={writes.save}
        />
      )}
    </CatalogList>
  );
}

/** The create dialog the header button opens, and the edit dialog of one row. */
function PackageDialogs({
  retryStale,
  editing,
  onClose,
  onSave,
}: {
  editing: PackageListEntry | undefined;
  onClose: () => void;
  retryStale: RetryStale;
  onSave: (input: SavePackageInput) => Promise<string | null>;
}) {
  const createDialog = usePageAction();
  return (
    <>
      {createDialog.open && (
        <PackageDialog
          retryStale={retryStale}
          entry={null}
          onClose={() => createDialog.setOpen(false)}
          onSave={onSave}
        />
      )}
      {editing && <PackageDialog retryStale={retryStale} entry={editing} onClose={onClose} onSave={onSave} />}
    </>
  );
}
