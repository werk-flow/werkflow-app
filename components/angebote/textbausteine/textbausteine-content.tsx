'use client';

import { useState } from 'react';
import { Undo2 } from 'lucide-react';

import { ANGEBOTE_CATALOGS, UNFILTERED } from '@/components/angebote/angebote-subpages';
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
import { Field } from '@/components/ui/field';
import { RadioGroup } from '@/components/ui/radio-group';
import { useBusyIds } from '@/hooks/use-busy-id';
import { useOptimisticList } from '@/hooks/use-optimistic-list';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { describeFailure } from '@werkflow/copy/action-messages';
import type { ActionFailure } from '@/lib/action-result';
import type { TextBlockListQuery } from '@/lib/price-catalog/list-page';
import { saveTextBlock, setTextBlockArchived } from '@/lib/price-catalog/text-block-actions';
import { TEXT_BLOCK_PLACEMENT } from '../list-placements';
import { ownWrites } from '@/lib/realtime/own-writes';
import type { TextBlockPage } from '@/lib/price-catalog/text-block-reads';
import {
  TEXT_BLOCK_FAILURE_MESSAGES,
  TEXT_BLOCK_KIND_LABELS,
  TEXT_BLOCK_SAVE_FAILED,
  TEXT_BLOCK_KINDS,
  type TextBlockKind,
  type TextBlockListEntry,
} from '@/lib/price-catalog/text-blocks';
import { TextBlockDialog, type TextBlockSave } from './textbaustein-dialog';
import { TextBlockListPreview } from './textbaustein-list-preview';
import { KIND_FILTER, TEXT_BLOCK_COLUMNS } from './textbausteine-columns';
import { TextBlockPhoneRow, TextBlockTableRow } from './textbausteine-table';

const { views } = ANGEBOTE_CATALOGS.textBlocks;
const ALL_KINDS = 'alle';

const KIND_OPTIONS = [
  { value: ALL_KINDS, label: 'Alle Verwendungen' },
  ...TEXT_BLOCK_KINDS.map((value) => ({ value, label: TEXT_BLOCK_KIND_LABELS[value] })),
] satisfies { value: TextBlockKind | typeof ALL_KINDS; label: string }[];

function kindFilter(kind: TextBlockKind | null, onChange: (kind: TextBlockKind | null) => void) {
  return {
    ...KIND_FILTER,
    value: kind ? TEXT_BLOCK_KIND_LABELS[kind] : UNFILTERED,
    fields: (id: string) => (
      <Field label={KIND_FILTER.label} htmlFor={id}>
        <RadioGroup
          options={KIND_OPTIONS}
          value={kind ?? ALL_KINDS}
          onChange={(value) => onChange(value === ALL_KINDS ? null : value)}
          stacked
        />
      </Field>
    ),
    ...(kind && { clear: () => onChange(null) }),
  };
}

const textBlockUrl = ({ kind, ...query }: TextBlockListQuery) => ({ ...catalogUrl(query), art: kind });

/** Whether a new Textbaustein belongs in the list as the URL filters it, so its pending row shows there. */
function belongsInList(input: TextBlockSave, query: TextBlockListQuery): boolean {
  if (query.view !== 'aktiv' || query.page !== 1) return false;
  if (query.kind && query.kind !== input.kind) return false;
  const search = query.search.toLowerCase();
  return !search || `${input.name} ${input.body}`.toLowerCase().includes(search);
}

type TextBlockOverlay = Pick<ReturnType<typeof useOptimisticList<TextBlockListEntry>>, 'update' | 'insert'>;

/** The row a save shows before its answer: the changed one, or a pending new one; null for none. */
function projectSave(
  input: TextBlockSave,
  entries: readonly TextBlockListEntry[],
  query: TextBlockListQuery,
  list: TextBlockOverlay,
): string | null {
  const draft = { kind: input.kind, name: input.name.trim(), body: input.body.trim() };
  const previous = entries.find((entry) => entry.id === input.textBlockId);
  if (previous) {
    list.update(previous.id, { ...previous, ...draft, version: input.expectedVersion + 1 });
    return previous.id;
  }
  if (!belongsInList(input, query)) return null;
  const tempId = `neu-${input.attemptKey}`;
  list.insert(tempId, { id: tempId, ...draft, version: 1, archived: false });
  return tempId;
}

/**
 * The writes of the list: a new or changed row shows at once and stays marked
 * until the route's new page lands; a refused write takes it back. Each save
 * names the organization that rendered the page.
 */
function useTextBlockWrites(
  entries: readonly TextBlockListEntry[],
  query: TextBlockListQuery,
  organizationId: string,
) {
  const { showBanner } = useBanner();
  const settle = useSettleOnChange(entries);
  const list = useOptimisticList({
    items: entries,
    getId: (entry) => entry.id,
    placement: TEXT_BLOCK_PLACEMENT,
  });
  const { run: runBusy, isBusy } = useBusyIds();

  /** Saves and answers null, or the refusal's sentence for the dialog after the row went back. */
  const save = async (input: TextBlockSave): Promise<string | null> => {
    const since = settle.markChange();
    const shown = projectSave(input, entries, query, list);
    const result = await ownWrites
      .track(saveTextBlock({ ...input, organizationId }))
      .catch((): ActionFailure<'save_failed'> => ({ success: false, error: 'save_failed' }));
    if (!result.success) {
      let refusal = describeFailure(result.error, TEXT_BLOCK_FAILURE_MESSAGES, TEXT_BLOCK_SAVE_FAILED);
      if (shown)
        list.revert(shown, refusal, (message) => {
          refusal = message;
        });
      return refusal;
    }
    if (shown && !input.textBlockId) {
      list.commit(shown, {
        id: result.textBlockId,
        kind: input.kind,
        name: input.name.trim(),
        body: input.body.trim(),
        version: result.version,
        archived: false,
      });
    } else if (shown) {
      list.settle(shown);
    }
    void runBusy(result.textBlockId, async () => {
      await settle(since);
    });
    showBanner({
      variant: 'success',
      message: input.textBlockId
        ? `Textbaustein „${input.name.trim()}“ gespeichert.`
        : `Textbaustein „${input.name.trim()}“ angelegt.`,
    });
    return null;
  };

  const setArchived = (entry: TextBlockListEntry, archived: boolean): void => {
    void runBusy(entry.id, async () => {
      const since = settle.markChange();
      if (archived === (query.view === 'archiviert')) list.insert(entry.id, { ...entry, archived });
      else list.remove(entry.id);
      const result = await ownWrites
        .track(setTextBlockArchived({ textBlockId: entry.id, archived }))
        .catch(() => null);
      if (!result?.success) {
        const reason = result
          ? describeFailure(result.error, TEXT_BLOCK_FAILURE_MESSAGES, 'Bitte versuche es erneut.')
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
    title: 'Noch keine Textbausteine',
    reason:
      'Textbausteine sparen dir das Abtippen wiederkehrender Einleitungen, Schlusstexte und Positionsbeschreibungen.',
    action: 'Ersten Textbaustein anlegen',
  },
  unmatched: {
    title: 'Keine Textbausteine gefunden',
    reason: 'Zu Suche, Verwendung und Ansicht passt kein Textbaustein.',
  },
  archive: {
    reason: 'Du hast noch keinen Textbaustein archiviert.',
    resetLabel: 'Aktive Textbausteine zeigen',
  },
};

const NO_ENTRIES: TextBlockPage['entries'] = [];

/**
 * The server selects the page: view, kind, search and count apply in the database before the page
 * boundary, and the URL owns that state. `page` is null when the read failed.
 */
export function TextBlocksContent({
  page: read,
  query,
  organizationId,
}: {
  page: TextBlockPage | null;
  query: TextBlockListQuery;
  organizationId: string;
}) {
  // Another session's save or archive reaches this list through the route's new render.
  useRealtimeRouterRefresh({ tables: ['offer_text_blocks'] });
  const { scope, page, stale, retryStale } = useCatalogRead(read, query);
  const entries = page?.entries ?? NO_ENTRIES;
  const { navigation, shown, narrow } = useNarrowing(query, textBlockUrl);
  const [editingId, setEditingId] = useState<string | null>(null);
  const writes = useTextBlockWrites(entries, query, organizationId);
  const visible = writes.list.items.map(({ item }) => item);
  const total = page && page.total + visible.length - entries.length;
  const preview = useRowPreview(page && visible, (entry) => entry.id, scope);
  const actions: ArchivableRowActions<TextBlockListEntry> = {
    onEdit: (entry) => setEditingId(entry.id),
    onSetArchived: writes.setArchived,
    isBusy: writes.isBusy,
  };
  const filters = [
    catalogArchiveFilter({ views, view: shown.view, onChange: (view) => narrow({ view }) }),
    kindFilter(shown.kind, (kind) => narrow({ kind })),
  ];
  const results: RegionState = !page
    ? { kind: 'failed', message: 'Textbausteine konnten nicht geladen werden' }
    : visible.length > 0
      ? {
          kind: 'ready',
          content: (
            <EditableCatalogRows
              entries={visible}
              actions={actions}
              isOptimistic={writes.list.isOptimistic}
              preview={preview}
              columns={TEXT_BLOCK_COLUMNS}
              PhoneRow={TextBlockPhoneRow}
              TableRow={TextBlockTableRow}
            />
          ),
        }
      : catalogEmpty({
          ...EMPTY,
          hasAny: page.hasAnyTextBlock,
          archiveOnly: query.view === 'archiviert' && !query.search && !query.kind,
          onReset: () => narrow({ search: '', view: 'aktiv', kind: null }),
        });

  return (
    <CatalogList
      copy={ANGEBOTE_CATALOGS.textBlocks}
      noun="Textbaustein"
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
          <TextBlockListPreview entry={preview.current} onEdit={actions.onEdit} onClose={preview.close} />
        )
      }
    >
      {page && (
        <TextBlockDialogs
          retryStale={retryStale}
          editing={entries.find((entry) => entry.id === editingId)}
          newKind={query.kind ?? 'einleitung'}
          onCloseEdit={() => setEditingId(null)}
          onSave={writes.save}
        />
      )}
    </CatalogList>
  );
}

/** The create dialog the header button opens, and the edit dialog of one row. */
function TextBlockDialogs({
  retryStale,
  editing,
  newKind,
  onCloseEdit,
  onSave,
}: {
  editing: TextBlockListEntry | undefined;
  newKind: TextBlockKind;
  onCloseEdit: () => void;
  retryStale: RetryStale;
  onSave: (input: TextBlockSave) => Promise<string | null>;
}) {
  const createDialog = usePageAction();
  return (
    <>
      {createDialog.open && (
        <TextBlockDialog
          retryStale={retryStale}
          entry={null}
          kind={newKind}
          onClose={() => createDialog.setOpen(false)}
          onSave={onSave}
        />
      )}
      {editing && (
        <TextBlockDialog
          retryStale={retryStale}
          entry={editing}
          kind={editing.kind}
          onClose={onCloseEdit}
          onSave={onSave}
        />
      )}
    </>
  );
}
