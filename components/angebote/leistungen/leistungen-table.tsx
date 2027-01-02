'use client';

import { Archive, ArchiveRestore, Euro, Pencil } from 'lucide-react';

import { CatalogPhoneRow, CatalogRows } from '@/components/angebote/catalog-rows';
import { PreviewOpener, type RowPreview } from '@/components/shared/list-preview';
import { ArchivedPill, RowNameButton, type ArchivableRowActions } from '@/components/shared/archivable-row';
import { Button } from '@/components/ui/button';
import { InlinePending } from '@/components/ui/inline-pending';
import { TableActionsCell } from '@/components/ui/row-actions';
import { RowActionsMenu, type RowActionMenuItem } from '@/components/ui/row-actions-menu';
import { TableCell, TableRow } from '@/components/ui/table';
import { formatTaxRate } from '@/lib/document-rendering/format';
import { LEISTUNG_KIND_LABELS, type LeistungListEntry } from '@/lib/price-catalog/types';
import { costRateLabel, NextPrice, SalePrice, salePriceLabel } from './leistung-prices';
import { LEISTUNG_COLUMNS } from './leistungen-columns';

export type LeistungRowActions = ArchivableRowActions<LeistungListEntry> & {
  onOpenPrices: (entry: LeistungListEntry) => void;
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

function LeistungTableRow({
  entry,
  actions,
  preview,
}: RowProps & { preview: RowPreview<LeistungListEntry> }) {
  const busy = actions.isBusy(entry.id);
  return (
    <TableRow
      rowId={entry.id}
      interactive
      open={preview.current === entry}
      className="text-action"
      onClick={() => preview.preview?.(entry.id) || actions.onOpenPrices(entry)}
    >
      <TableCell identity className="max-w-0">
        <div className="flex items-center gap-2 text-sm">
          <RowNameButton name={entry.name} onOpen={() => actions.onOpenPrices(entry)} />
          {entry.archived && <ArchivedPill />}
        </div>
        <div className="truncate text-xs text-muted-foreground" title={entry.description || undefined}>
          <PreviewOpener
            entry={entry}
            preview={preview}
            label={`${entry.leistungNumber} ${entry.name}`}
            className="tabular-nums"
          >
            {entry.leistungNumber}
          </PreviewOpener>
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

/** The whole row opens the prices. */
function LeistungPhoneRow({ entry, actions }: RowProps) {
  return (
    <CatalogPhoneRow
      entry={entry}
      busy={actions.isBusy(entry.id)}
      onOpen={() => actions.onOpenPrices(entry)}
      menu={<RowActionsMenu actions={rowMenu({ entry, actions }, true)} />}
    >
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
    </CatalogPhoneRow>
  );
}

export function LeistungRows({
  entries,
  actions,
  preview,
}: {
  entries: readonly LeistungListEntry[];
  actions: LeistungRowActions;
  preview: RowPreview<LeistungListEntry>;
}) {
  return (
    <CatalogRows
      entries={entries}
      columns={LEISTUNG_COLUMNS}
      phoneRow={(entry) => <LeistungPhoneRow entry={entry} actions={actions} />}
      tableRow={(entry) => <LeistungTableRow entry={entry} actions={actions} preview={preview} />}
    />
  );
}
