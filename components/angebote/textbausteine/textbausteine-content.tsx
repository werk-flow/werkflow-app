'use client';

import { useState } from 'react';
import { TextQuote, Undo2 } from 'lucide-react';

import { usePageAction } from '@/components/shared/page-action';
import { ListPagination } from '@/components/shared/list-pagination';
import { useBanner } from '@/components/ui/banner';
import { EmptyState } from '@/components/ui/empty-state';
import { RefreshButton } from '@/components/ui/refresh-button';
import { SearchInput } from '@/components/ui/search-input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useBusyIds } from '@/hooks/use-busy-id';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useOptimisticList } from '@/hooks/use-optimistic-list';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { describeFailure } from '@werkflow/copy/action-messages';
import type { ActionFailure } from '@/lib/action-result';
import {
  leistungListViewSchema,
  type LeistungListView,
  type TextBlockListQuery,
} from '@/lib/price-catalog/list-page';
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
import { TextBlocksCards, TextBlocksTable, type TextBlockRowActions } from './textbausteine-table';

const ALL_KINDS = 'alle';

type Filters = { view: LeistungListView; kind: TextBlockKind | null; search: string };

/** The view and kind switches, the search and the refresh; stacks on phones. */
function TextBlocksToolbar({
  filters,
  onChange,
}: {
  filters: Filters;
  onChange: (next: Partial<Filters>) => void;
}) {
  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex flex-col gap-3 sm:flex-row">
        <Select
          value={filters.view}
          onValueChange={(value) => {
            const parsed = leistungListViewSchema.safeParse(value);
            if (parsed.success) onChange({ view: parsed.data });
          }}
        >
          <SelectTrigger className="h-8 w-full sm:w-48" aria-label="Textbausteine anzeigen">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="aktiv">Aktive Bausteine</SelectItem>
            <SelectItem value="archiviert">Archivierte</SelectItem>
          </SelectContent>
        </Select>
        <Select
          value={filters.kind ?? ALL_KINDS}
          onValueChange={(value) =>
            onChange({ kind: TEXT_BLOCK_KINDS.find((kind) => kind === value) ?? null })
          }
        >
          <SelectTrigger className="h-8 w-full sm:w-48" aria-label="Textbausteine nach Verwendung">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_KINDS}>Alle Verwendungen</SelectItem>
            {TEXT_BLOCK_KINDS.map((kind) => (
              <SelectItem key={kind} value={kind}>
                {TEXT_BLOCK_KIND_LABELS[kind]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex min-w-0 items-center gap-2 sm:flex-1 sm:justify-end">
        <SearchInput
          wrapperClassName="min-w-0 flex-1 sm:max-w-xs"
          value={filters.search}
          onValueChange={(search) => onChange({ search })}
          className="h-8"
          placeholder="Name oder Text…"
          aria-label="Textbausteine durchsuchen"
        />
        <RefreshButton label="Liste aktualisieren" />
      </div>
    </div>
  );
}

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
        actionIcon: <Undo2 className="size-4" />,
        onAction: () => setArchived(entry, !archived),
      });
      await settle(since);
    });
  };

  return { save, setArchived, isBusy: (id: string) => isBusy(id) || list.isOptimistic(id), list };
}

/**
 * The server selects the page: view, kind, search and count apply in the
 * database before the page boundary, and the URL owns that state.
 */
export function TextBlocksContent({
  entries,
  total,
  hasAnyTextBlock,
  query,
  organizationId,
}: TextBlockPage & { query: TextBlockListQuery; organizationId: string }) {
  // Another session's save or archive reaches this list through the route's new render.
  useRealtimeRouterRefresh({ tables: ['offer_text_blocks'] });
  const navigation = useListNavigation();
  // The typed text and the chosen switches stay ahead of the URL while the read is under way.
  const [filters, setFilters] = useState<Filters>(query);
  const shown: Filters = navigation.busy ? filters : query;
  const [editingId, setEditingId] = useState<string | null>(null);
  const writes = useTextBlockWrites(entries, query, organizationId);
  const visibleEntries = writes.list.items.map(({ item }) => item);
  const shownTotal = total + visibleEntries.length - entries.length;
  const actions: TextBlockRowActions = {
    onEdit: (entry) => setEditingId(entry.id),
    onSetArchived: writes.setArchived,
    isBusy: writes.isBusy,
  };
  const changeFilters = (next: Partial<Filters>, delay = 'search' in next ? 250 : 0) => {
    setFilters({ ...shown, ...next });
    navigation.navigate(
      {
        ...('view' in next && { ansicht: next.view === 'aktiv' ? null : (next.view ?? null) }),
        ...('kind' in next && { art: next.kind ?? null }),
        ...('search' in next && { q: next.search ?? '' }),
        page: 1,
      },
      delay,
    );
  };

  return (
    <>
      <div className="mb-4 flex flex-col gap-3">
        <TextBlocksToolbar filters={shown} onChange={changeFilters} />
        <p className="text-sm text-muted-foreground">
          {shownTotal} {shownTotal === 1 ? 'Textbaustein' : 'Textbausteine'}
        </p>
      </div>
      {visibleEntries.length === 0 ? (
        <TextBlocksEmpty
          hasAnyTextBlock={hasAnyTextBlock}
          query={query}
          onReset={() => changeFilters({ view: 'aktiv', kind: null, search: '' }, 0)}
        />
      ) : (
        <>
          <TextBlocksCards
            entries={visibleEntries}
            actions={actions}
            isOptimistic={writes.list.isOptimistic}
          />
          <TextBlocksTable
            entries={visibleEntries}
            actions={actions}
            isOptimistic={writes.list.isOptimistic}
          />
        </>
      )}
      <ListPagination
        label="Textbausteine"
        page={query.page}
        total={shownTotal}
        busy={navigation.busy}
        onPageChange={(page) => navigation.navigate({ page })}
      />
      <TextBlockDialogs
        entries={entries}
        editingId={editingId}
        newKind={query.kind ?? 'einleitung'}
        onCloseEdit={() => setEditingId(null)}
        onSave={writes.save}
      />
    </>
  );
}

/** The create dialog the header button opens, and the edit dialog of one row. */
function TextBlockDialogs({
  entries,
  editingId,
  newKind,
  onCloseEdit,
  onSave,
}: {
  entries: readonly TextBlockListEntry[];
  editingId: string | null;
  newKind: TextBlockKind;
  onCloseEdit: () => void;
  onSave: (input: TextBlockSave) => Promise<string | null>;
}) {
  const createDialog = usePageAction();
  const editing = entries.find((entry) => entry.id === editingId);
  return (
    <>
      {createDialog.open && (
        <TextBlockDialog
          entry={null}
          kind={newKind}
          onClose={() => createDialog.setOpen(false)}
          onSave={onSave}
        />
      )}
      {editing && (
        <TextBlockDialog entry={editing} kind={editing.kind} onClose={onCloseEdit} onSave={onSave} />
      )}
    </>
  );
}

function TextBlocksEmpty({
  hasAnyTextBlock,
  query,
  onReset,
}: {
  hasAnyTextBlock: boolean;
  query: TextBlockListQuery;
  onReset: () => void;
}) {
  if (!hasAnyTextBlock) {
    return (
      <EmptyState
        icon={TextQuote}
        title="Noch keine Textbausteine"
        reason="Textbausteine sparen dir das Abtippen wiederkehrender Einleitungen, Schlusstexte und Positionsbeschreibungen."
        nextStep="Lege den ersten über „Textbaustein anlegen“ an."
      />
    );
  }
  const archiveOnly = query.view === 'archiviert' && !query.search && !query.kind;
  return (
    <EmptyState
      icon={TextQuote}
      title="Keine Textbausteine gefunden"
      reason={
        archiveOnly
          ? 'Du hast noch keinen Textbaustein archiviert.'
          : 'Zu Suche, Verwendung und Ansicht passt kein Textbaustein.'
      }
      resetLabel={archiveOnly ? 'Aktive Textbausteine zeigen' : undefined}
      onReset={onReset}
    />
  );
}
