'use client';

import { Archive, ArchiveRestore, Pencil } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { InlinePending } from '@/components/ui/inline-pending';
import { ListRow, ListRowActions } from '@/components/ui/list-row';
import { PlainButton } from '@/components/ui/plain-button';
import { RowActionsMenu, type RowActionMenuItem } from '@/components/ui/row-actions-menu';
import { ColumnsTableHeader } from '@/components/ui/skeleton-table';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import { quantityInput } from '@/lib/invoices/draft-form';
import { INVENTORY_UNITS } from '@/lib/inventory/units';
import type { PackageLine, PackageListEntry } from '@/lib/price-catalog/packages';
import { PACKAGE_COLUMNS } from './leistungspakete-columns';

export type PackageRowActions = {
  onEdit: (entry: PackageListEntry) => void;
  onSetArchived: (entry: PackageListEntry, archived: boolean) => void;
  isBusy: (id: string) => boolean;
  isOptimistic: (id: string) => boolean;
};

/** „0,5 Std Monteurstunde“ */
function lineLabel(line: PackageLine): string {
  const unit = INVENTORY_UNITS.find((candidate) => candidate.code === line.unit)?.shortLabel ?? '';
  return [quantityInput(line.quantity), unit, line.name].filter(Boolean).join(' ');
}

/** The lines in order, and how many of them name an archived article or Leistung. */
function PackageLineSummary({ entry }: { entry: PackageListEntry }) {
  const archived = entry.lines.filter((line) => line.archived).length;
  return (
    <>
      <p className="line-clamp-2 text-sm text-muted-foreground">{entry.lines.map(lineLabel).join(' · ')}</p>
      {archived > 0 && (
        <p className="text-xs text-warning-text">
          {archived === 1
            ? '1 Zeile ist archiviert und wird beim Einfügen ausgelassen.'
            : `${String(archived)} Zeilen sind archiviert und werden beim Einfügen ausgelassen.`}
        </p>
      )}
    </>
  );
}

/** The row's menu with its pending marker: edit, and archive or restore. */
function PackageRowMenu({ entry, actions }: { entry: PackageListEntry; actions: PackageRowActions }) {
  const busy = actions.isBusy(entry.id);
  const items: RowActionMenuItem[] = [
    { label: 'Bearbeiten', icon: <Pencil className="size-4" />, onSelect: () => actions.onEdit(entry) },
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
  return (
    <div className="flex items-center justify-end gap-1">
      <InlinePending active={busy} />
      <RowActionsMenu actions={items} disabled={busy} />
    </div>
  );
}

/** The name, which opens the Paket. */
function PackageName({ entry, actions }: { entry: PackageListEntry; actions: PackageRowActions }) {
  return (
    <PlainButton
      className="block max-w-full truncate rounded-sm text-left text-sm font-medium"
      onClick={(event) => {
        event.stopPropagation();
        actions.onEdit(entry);
      }}
    >
      {entry.name}
    </PlainButton>
  );
}

/** Desktop table; a row opens its Paket. */
export function PackagesTable({
  entries,
  actions,
}: {
  entries: readonly PackageListEntry[];
  actions: PackageRowActions;
}) {
  return (
    <div className="hidden md:block">
      <Table>
        <ColumnsTableHeader columns={PACKAGE_COLUMNS} />
        <TableBody>
          {entries.map((entry) => (
            <TableRow
              key={entry.id}
              rowId={entry.id}
              unconfirmed={actions.isOptimistic(entry.id)}
              interactive
              onClick={() => actions.onEdit(entry)}
            >
              <TableCell className="max-w-0">
                <PackageName entry={entry} actions={actions} />
              </TableCell>
              <TableCell className="max-w-0">
                <PackageLineSummary entry={entry} />
              </TableCell>
              <TableCell className="tabular-nums text-muted-foreground">{entry.version}</TableCell>
              <TableCell onClick={(event) => event.stopPropagation()}>
                <PackageRowMenu entry={entry} actions={actions} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** Phone cards with every column's information. */
export function PackagesCards({
  entries,
  actions,
}: {
  entries: readonly PackageListEntry[];
  actions: PackageRowActions;
}) {
  return (
    <div className="space-y-2 md:hidden">
      {entries.map((entry) => (
        <ListRow
          key={entry.id}
          rowId={entry.id}
          unconfirmed={actions.isOptimistic(entry.id)}
          interactive
          onClick={() => actions.onEdit(entry)}
        >
          <div className="min-w-0 flex-1 space-y-1">
            <PackageName entry={entry} actions={actions} />
            <PackageLineSummary entry={entry} />
            <p className="text-xs text-muted-foreground">Fassung {entry.version}</p>
            {entry.archived && <Badge variant="outline">Archiviert</Badge>}
          </div>
          <ListRowActions>
            <PackageRowMenu entry={entry} actions={actions} />
          </ListRowActions>
        </ListRow>
      ))}
    </div>
  );
}
