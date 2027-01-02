'use client';

import { CatalogPhoneRow, type EditableRowProps } from '@/components/angebote/catalog-rows';
import { PreviewOpener, type RowPreview } from '@/components/shared/list-preview';
import { ArchivableRowMenu, ArchivedPill, RowNameButton } from '@/components/shared/archivable-row';
import { TableActionsCell } from '@/components/ui/row-actions';
import { TableCell, TableRow } from '@/components/ui/table';
import { TEXT_BLOCK_KIND_LABELS, type TextBlockListEntry } from '@/lib/price-catalog/text-blocks';

type RowProps = EditableRowProps<TextBlockListEntry>;

export function TextBlockTableRow({
  entry,
  actions,
  unconfirmed,
  preview,
}: RowProps & { preview: RowPreview<TextBlockListEntry> }) {
  const kind = TEXT_BLOCK_KIND_LABELS[entry.kind];
  return (
    <TableRow
      rowId={entry.id}
      unconfirmed={unconfirmed}
      interactive
      open={preview.current === entry}
      className="text-action"
      onClick={() => preview.preview?.(entry.id) || actions.onEdit(entry)}
    >
      <TableCell identity className="max-w-0">
        <div className="flex items-center gap-2 text-sm">
          <RowNameButton
            disabled={actions.isBusy(entry.id)}
            name={entry.name}
            onOpen={() => actions.onEdit(entry)}
          />
          {entry.archived && <ArchivedPill />}
        </div>
      </TableCell>
      <TableCell>
        <PreviewOpener entry={entry} preview={preview} label={`${entry.name}, ${kind}`}>
          {kind}
        </PreviewOpener>
      </TableCell>
      <TableCell className="max-w-0">
        <p className="line-clamp-2 text-muted-foreground wrap-anywhere">{entry.body}</p>
      </TableCell>
      <TableActionsCell className="text-right">
        <ArchivableRowMenu entry={entry} actions={actions} />
      </TableActionsCell>
    </TableRow>
  );
}

/** The whole row opens the text block. */
export function TextBlockPhoneRow({ entry, actions, unconfirmed }: RowProps) {
  return (
    <CatalogPhoneRow
      entry={entry}
      busy={actions.isBusy(entry.id)}
      unconfirmed={unconfirmed}
      onOpen={() => actions.onEdit(entry)}
      menu={<ArchivableRowMenu entry={entry} actions={actions} />}
    >
      <div className="mt-0.5 space-y-0.5 text-xs text-muted-foreground wrap-anywhere">
        <p>{TEXT_BLOCK_KIND_LABELS[entry.kind]}</p>
        <p className="line-clamp-2">{entry.body}</p>
      </div>
      {entry.archived && (
        <div className="mt-1 flex">
          <ArchivedPill />
        </div>
      )}
    </CatalogPhoneRow>
  );
}
