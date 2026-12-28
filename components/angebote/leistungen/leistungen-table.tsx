'use client';

import { Archive, ArchiveRestore, Euro, Pencil } from 'lucide-react';

import type { useRowPreview } from '@/components/shared/list-preview';
import { ListPageRows } from '@/components/shared/list-page';
import { ListEndControl } from '@/components/shared/list-result-frame';
import { Button } from '@/components/ui/button';
import { InlinePending } from '@/components/ui/inline-pending';
import { ListRow } from '@/components/ui/list-row';
import { PlainButton } from '@/components/ui/plain-button';
import { TableActionsCell } from '@/components/ui/row-actions';
import { RowActionsMenu, type RowActionMenuItem } from '@/components/ui/row-actions-menu';
import { TableCell, TableRow } from '@/components/ui/table';
import { formatTaxRate } from '@/lib/document-rendering/format';
import { LEISTUNG_KIND_LABELS, type LeistungListEntry } from '@/lib/price-catalog/types';
import { ArchivedPill, costRateLabel, NextPrice, SalePrice, salePriceLabel } from './leistung-prices';
import { ListTableFrame } from '@/components/ui/skeleton-table';
import { LEISTUNG_COLUMNS } from './leistungen-columns';

type Preview = ReturnType<typeof useRowPreview<LeistungListEntry>>;

export type LeistungRowActions = {
  onOpenPrices: (entry: LeistungListEntry) => void;
  onEdit: (entry: LeistungListEntry) => void;
  onSetArchived: (entry: LeistungListEntry, archived: boolean) => void;
  isBusy: (id: string) => boolean;
};

type RowProps = { entry: LeistungListEntry; actions: LeistungRowActions };

/** An archived service takes no change until it is restored. The table draws „Bearbeiten“ beside its menu. */
function rowMenu({ entry, actions }: RowProps, editable: boolean): RowActionMenuItem[] {
  return [
    { label: 'Preise', icon: <Euro className="size-4" />, onSelect: () => actions.onOpenPrices(entry) },
    ...(editable && !entry.archived
      ? [{ label: 'Bearbeiten', icon: <Pencil className="size-4" />, onSelect: () => actions.onEdit(entry) }]
      : []),
    entry.archived
      ? {
          label: 'Wiederherstellen',
          icon: <ArchiveRestore className="size-4" />,
          onSelect: () => actions.onSetArchived(entry, false),
        }
      : {
          label: 'Archivieren',
          icon: <Archive className="size-4" />,
          onSelect: () => actions.onSetArchived(entry, true),
          separatorBefore: true,
        },
  ];
}

function NameButton({ entry, actions }: RowProps) {
  return (
    <PlainButton
      title={entry.name}
      className="press-link min-w-0 truncate rounded-sm text-left font-semibold hover:underline"
      onClick={(event) => {
        event.stopPropagation();
        actions.onOpenPrices(entry);
      }}
    >
      {entry.name}
    </PlainButton>
  );
}

function LeistungTableRow({ entry, actions, preview }: RowProps & { preview: Preview }) {
  const { preview: show } = preview;
  const open = preview.current === entry;
  const busy = actions.isBusy(entry.id);
  return (
    <TableRow
      rowId={entry.id}
      interactive
      open={open}
      className="text-action"
      onClick={() => show?.(entry.id) || actions.onOpenPrices(entry)}
    >
      <TableCell identity className="max-w-0">
        <div className="flex items-center gap-2 text-sm">
          <NameButton entry={entry} actions={actions} />
          {entry.archived && <ArchivedPill />}
        </div>
        <div className="truncate text-xs text-muted-foreground" title={entry.description || undefined}>
          {show ? (
            <PlainButton
              ref={open ? preview.opener : null}
              aria-label={`Vorschau: ${entry.leistungNumber} ${entry.name}`}
              aria-pressed={open}
              className="tabular-nums"
              onClick={(event) => {
                event.stopPropagation();
                show(entry.id);
              }}
            >
              {entry.leistungNumber}
            </PlainButton>
          ) : (
            <span className="tabular-nums">{entry.leistungNumber}</span>
          )}
          {entry.description && (
            <>
              {' · '}
              <span>{entry.description}</span>
            </>
          )}
        </div>
      </TableCell>
      <TableCell>{LEISTUNG_KIND_LABELS[entry.kind]}</TableCell>
      <TableCell numeric>
        <SalePrice entry={entry} />
      </TableCell>
      <TableCell numeric className="text-muted-foreground">
        {costRateLabel(entry)}
      </TableCell>
      <TableCell className="tabular-nums">{formatTaxRate(entry.taxRateBasisPoints)}</TableCell>
      <TableActionsCell className="text-right">
        <div className="flex items-center justify-end gap-1">
          <InlinePending active={busy} />
          {!entry.archived && (
            <Button
              variant="ghost"
              size="icon"
              label="Bearbeiten"
              disabled={busy}
              onClick={() => actions.onEdit(entry)}
            >
              <Pencil />
            </Button>
          )}
          <RowActionsMenu actions={rowMenu({ entry, actions }, false)} disabled={busy} />
        </div>
      </TableActionsCell>
    </TableRow>
  );
}

/** The whole row opens the prices; its menu has a target of its own. */
function LeistungPhoneRow({ entry, actions }: RowProps) {
  return (
    <div role="group" aria-label={entry.name} className="flex min-w-0 items-center gap-3">
      <ListRow
        variant="result"
        rowId={entry.id}
        interactive
        className="min-w-0 flex-1"
        onClick={() => actions.onOpenPrices(entry)}
      >
        <div className="flex">
          <NameButton entry={entry} actions={actions} />
        </div>
        <div className="mt-0.5 space-y-0.5 text-xs text-muted-foreground wrap-anywhere">
          {entry.description && <p className="line-clamp-2">{entry.description}</p>}
          <p className="tabular-nums">
            {entry.leistungNumber} · {LEISTUNG_KIND_LABELS[entry.kind]} · MwSt.{' '}
            {formatTaxRate(entry.taxRateBasisPoints)}
          </p>
        </div>
        <div className="mt-0.5 flex flex-wrap items-baseline gap-x-3 text-sm tabular-nums">
          <p>{salePriceLabel(entry)}</p>
          <p className="text-xs text-muted-foreground">Kostensatz {costRateLabel(entry)}</p>
        </div>
        <NextPrice entry={entry} />
        {entry.archived && (
          <div className="mt-1 flex">
            <ArchivedPill />
          </div>
        )}
      </ListRow>
      <ListEndControl>
        {actions.isBusy(entry.id) ? (
          <InlinePending active />
        ) : (
          <RowActionsMenu actions={rowMenu({ entry, actions }, true)} />
        )}
      </ListEndControl>
    </div>
  );
}

/** The page's services: flat rows on a phone, a table from the tablet width on. */
export function LeistungRows({
  entries,
  actions,
  preview,
}: {
  entries: readonly LeistungListEntry[];
  actions: LeistungRowActions;
  preview: Preview;
}) {
  return (
    <>
      <ListPageRows composed>
        {entries.map((entry) => (
          <LeistungPhoneRow key={entry.id} entry={entry} actions={actions} />
        ))}
      </ListPageRows>
      <ListTableFrame columns={LEISTUNG_COLUMNS}>
        {entries.map((entry) => (
          <LeistungTableRow key={entry.id} entry={entry} actions={actions} preview={preview} />
        ))}
      </ListTableFrame>
    </>
  );
}
