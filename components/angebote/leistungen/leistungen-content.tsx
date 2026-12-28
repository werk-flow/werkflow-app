'use client';

import { useState } from 'react';
import { Undo2 } from 'lucide-react';

import { ANGEBOTE_CATALOGS } from '@/components/angebote/angebote-subpages';
import { CatalogList } from '@/components/angebote/catalog-list';
import { catalogArchiveFilter, catalogUrl } from '@/components/angebote/catalog-archive-filter';
import { useNarrowing } from '@/components/angebote/use-narrowing';
import { useRowPreview } from '@/components/shared/list-preview';
import { useGroupRead } from '@/hooks/use-group-read';
import type { RetryStale } from '@/components/dokumente/stale-record-guard';
import { PageActionButton, usePageAction } from '@/components/shared/page-action';
import type { RegionState } from '@/components/shared/section';
import { useBanner } from '@/components/ui/banner';
import { useBusyIds } from '@/hooks/use-busy-id';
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
import type { LeistungListQuery, LeistungPage } from '@/lib/price-catalog/list-page';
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
import { LeistungListPreview } from './leistung-list-preview';
import { LeistungRows, type LeistungRowActions } from './leistungen-table';

const { views } = ANGEBOTE_CATALOGS.leistungen;

type OpenDialog = { kind: 'edit' | 'prices'; leistungId: string } | null;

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
        actionIcon: <Undo2 size={16} />,
        onAction: () => setArchived(entry, !archived),
      });
      await settle(since);
    });
  };

  return { submitDialog, addPrice, setArchived, isBusy };
}

function emptyLeistungen(
  hasAnyLeistung: boolean,
  query: LeistungListQuery,
  reset: () => void,
): Extract<RegionState, { kind: 'empty' }> {
  if (!hasAnyLeistung)
    return {
      kind: 'empty',
      empty: {
        title: 'Noch keine Leistungen',
        reason: 'Leistungen sind die Preise für Arbeitszeit, Anfahrt und Pauschalen in deinen Angeboten.',
        action: <PageActionButton variant="outline">Erste Leistung anlegen</PageActionButton>,
      },
    };
  const archiveOnly = query.view === 'archiviert' && !query.search;
  return {
    kind: 'empty',
    empty: {
      title: 'Keine Leistungen gefunden',
      reason: archiveOnly
        ? 'Du hast noch keine Leistung archiviert.'
        : 'Zu Suche und Ansicht passt keine Leistung.',
      resetLabel: archiveOnly ? 'Aktive Leistungen zeigen' : undefined,
      onReset: reset,
    },
  };
}

const NO_ENTRIES: LeistungPage['entries'] = [];

/**
 * The server selects the page: view, search and count apply in the database before the page boundary,
 * and the URL owns that state. `page` is null when the read failed: the tools stay, and „Leistung
 * anlegen“ hides with the list.
 */
export function LeistungenContent({
  page: read,
  query,
}: {
  page: LeistungPage | null;
  query: LeistungListQuery;
}) {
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
  const scope = JSON.stringify(query);
  const { shown: page, stale } = useGroupRead(read, scope);
  const entries = page?.entries ?? NO_ENTRIES;
  const { navigation, shown, narrow } = useNarrowing(query, catalogUrl);
  const [openDialog, setOpenDialog] = useState<OpenDialog>(null);
  const writes = useLeistungWrites(entries);
  const preview = useRowPreview(page && entries, (entry) => entry.id, scope);
  const actions: LeistungRowActions = {
    onOpenPrices: (entry) => setOpenDialog({ kind: 'prices', leistungId: entry.id }),
    onEdit: (entry) => setOpenDialog({ kind: 'edit', leistungId: entry.id }),
    onSetArchived: writes.setArchived,
    isBusy: writes.isBusy,
  };
  const filters = [catalogArchiveFilter({ views, view: shown.view, onChange: (view) => narrow({ view }) })];
  const results: RegionState = !page
    ? { kind: 'failed', message: 'Leistungen konnten nicht geladen werden' }
    : entries.length > 0
      ? { kind: 'ready', content: <LeistungRows entries={entries} actions={actions} preview={preview} /> }
      : emptyLeistungen(page.hasAnyLeistung, query, () => narrow({ search: '', view: 'aktiv' }));

  return (
    <CatalogList
      noun="Leistung"
      total={page?.total ?? null}
      page={query.page}
      navigation={navigation}
      stale={stale}
      copy={ANGEBOTE_CATALOGS.leistungen}
      search={shown.search}
      onSearchChange={(search) => narrow({ search }, 250)}
      filters={filters}
      results={results}
      detail={
        page && preview.current ? (
          <LeistungListPreview
            entry={preview.current}
            priceDate={page.priceDate}
            onOpenPrices={actions.onOpenPrices}
            onClose={preview.close}
          />
        ) : undefined
      }
    >
      {page && (
        <LeistungDialogs
          retryStale={
            stale.stale
              ? async () => {
                  await stale.onRetry();
                }
              : undefined
          }
          openDialog={openDialog}
          entries={entries}
          priceDate={page.priceDate}
          writes={writes}
          onClose={() => setOpenDialog(null)}
        />
      )}
    </CatalogList>
  );
}

/** The create dialog the header button opens, and the edit or price dialog of one row. */
function LeistungDialogs({
  retryStale,
  openDialog,
  entries,
  priceDate,
  writes,
  onClose,
}: {
  retryStale: RetryStale;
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
          retryStale={retryStale}
          entry={null}
          onClose={() => createDialog.setOpen(false)}
          onSubmit={writes.submitDialog}
        />
      )}
      {openDialog?.kind === 'edit' && entry && (
        <LeistungDialog
          retryStale={retryStale}
          entry={entry}
          onClose={onClose}
          onSubmit={writes.submitDialog}
        />
      )}
      {openDialog?.kind === 'prices' && entry && (
        <LeistungPriceDialog
          retryStale={retryStale}
          entry={entry}
          priceDate={priceDate}
          onClose={onClose}
          onAddPrice={writes.addPrice}
        />
      )}
    </>
  );
}
