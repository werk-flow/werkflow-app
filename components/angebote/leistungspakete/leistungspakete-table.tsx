'use client';

import { CatalogPhoneRow, type EditableRowProps } from '@/components/angebote/catalog-rows';
import { PreviewOpener, type RowPreview } from '@/components/shared/list-preview';
import { ArchivableRowMenu, ArchivedPill, RowNameButton } from '@/components/shared/archivable-row';
import { TableActionsCell } from '@/components/ui/row-actions';
import { TableCell, TableRow } from '@/components/ui/table';
import type { PackageListEntry } from '@/lib/price-catalog/packages';
import { PackageLineSummary } from './leistungspaket-lines';

type RowProps = EditableRowProps<PackageListEntry>;

export function PackageTableRow({
  entry,
  actions,
  unconfirmed,
  preview,
}: RowProps & { preview: RowPreview<PackageListEntry> }) {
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
      <TableCell className="max-w-0">
        <PackageLineSummary entry={entry} />
      </TableCell>
      <TableCell className="tabular-nums text-muted-foreground">
        <PreviewOpener
          entry={entry}
          preview={preview}
          label={`${entry.name}, Fassung ${String(entry.version)}`}
        >
          {entry.version}
        </PreviewOpener>
      </TableCell>
      <TableActionsCell className="text-right">
        <ArchivableRowMenu entry={entry} actions={actions} />
      </TableActionsCell>
    </TableRow>
  );
}

/** The whole row opens the package. */
export function PackagePhoneRow({ entry, actions, unconfirmed }: RowProps) {
  return (
    <CatalogPhoneRow
      entry={entry}
      busy={actions.isBusy(entry.id)}
      unconfirmed={unconfirmed}
      onOpen={() => actions.onEdit(entry)}
      menu={<ArchivableRowMenu entry={entry} actions={actions} />}
    >
      <div className="mt-0.5 space-y-0.5 text-xs wrap-anywhere">
        <PackageLineSummary entry={entry} />
        <p className="tabular-nums text-muted-foreground">Fassung {entry.version}</p>
      </div>
      {entry.archived && (
        <div className="mt-1 flex">
          <ArchivedPill />
        </div>
      )}
    </CatalogPhoneRow>
  );
}
