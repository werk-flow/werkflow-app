'use client';

import { ArchivableRowMenu, RowNameButton } from '@/components/shared/archivable-row';
import { StatusPill } from '@/components/ui/badge';
import { ListRowActions, TableActionsCell } from '@/components/ui/row-actions';
import { ListRow } from '@/components/ui/list-row';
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
};

type PackageListProps = {
  entries: readonly PackageListEntry[];
  actions: PackageRowActions;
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

/** The row's menu with its pending marker. */
function PackageRowMenu({ entry, actions }: { entry: PackageListEntry; actions: PackageRowActions }) {
  return (
    <ArchivableRowMenu
      busy={actions.isBusy(entry.id)}
      archived={entry.archived}
      onEdit={() => actions.onEdit(entry)}
      onSetArchived={(archived) => actions.onSetArchived(entry, archived)}
    />
  );
}

/** Desktop table; a row opens its Paket. */
export function PackagesTable({ entries, actions, isOptimistic }: PackageListProps) {
  return (
    <div className="hidden md:block">
      <Table>
        <ColumnsTableHeader columns={PACKAGE_COLUMNS} />
        <TableBody>
          {entries.map((entry) => (
            <TableRow
              key={entry.id}
              rowId={entry.id}
              unconfirmed={isOptimistic(entry.id)}
              interactive
              onClick={() => actions.onEdit(entry)}
            >
              <TableCell className="max-w-0">
                <RowNameButton name={entry.name} onOpen={() => actions.onEdit(entry)} />
              </TableCell>
              <TableCell className="max-w-0">
                <PackageLineSummary entry={entry} />
              </TableCell>
              <TableCell className="tabular-nums text-muted-foreground">{entry.version}</TableCell>
              <TableActionsCell className="text-right">
                <PackageRowMenu entry={entry} actions={actions} />
              </TableActionsCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** Phone cards with every column's information. */
export function PackagesCards({ entries, actions, isOptimistic }: PackageListProps) {
  return (
    <div className="space-y-2 md:hidden">
      {entries.map((entry) => (
        <ListRow
          key={entry.id}
          rowId={entry.id}
          unconfirmed={isOptimistic(entry.id)}
          interactive
          onClick={() => actions.onEdit(entry)}
        >
          <div className="min-w-0 flex-1 space-y-1">
            <RowNameButton name={entry.name} onOpen={() => actions.onEdit(entry)} />
            <PackageLineSummary entry={entry} />
            <p className="text-xs text-muted-foreground">Fassung {entry.version}</p>
            {entry.archived && (
              <StatusPill domain="archive" state="archived">
                Archiviert
              </StatusPill>
            )}
          </div>
          <ListRowActions>
            <PackageRowMenu entry={entry} actions={actions} />
          </ListRowActions>
        </ListRow>
      ))}
    </div>
  );
}
