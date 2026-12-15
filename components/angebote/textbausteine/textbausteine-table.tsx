'use client';

import { ArchivableRowMenu, RowNameButton } from '@/components/shared/archivable-row';
import { StatusPill } from '@/components/ui/badge';
import { ListRowActions, TableActionsCell } from '@/components/ui/row-actions';
import { ListRow } from '@/components/ui/list-row';
import { ColumnsTableHeader } from '@/components/ui/skeleton-table';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import { TEXT_BLOCK_KIND_LABELS, type TextBlockListEntry } from '@/lib/price-catalog/text-blocks';
import { TEXT_BLOCK_COLUMNS } from './textbausteine-columns';

export type TextBlockRowActions = {
  onEdit: (entry: TextBlockListEntry) => void;
  onSetArchived: (entry: TextBlockListEntry, archived: boolean) => void;
  isBusy: (id: string) => boolean;
};

type TextBlockListProps = {
  entries: readonly TextBlockListEntry[];
  actions: TextBlockRowActions;
  isOptimistic: (id: string) => boolean;
};

/** Desktop table; a row opens its Textbaustein. */
export function TextBlocksTable({ entries, actions, isOptimistic }: TextBlockListProps) {
  return (
    <div className="hidden md:block">
      <Table>
        <ColumnsTableHeader columns={TEXT_BLOCK_COLUMNS} />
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
              <TableCell>{TEXT_BLOCK_KIND_LABELS[entry.kind]}</TableCell>
              <TableCell className="max-w-0">
                <p className="line-clamp-2 text-sm text-muted-foreground">{entry.body}</p>
              </TableCell>
              <TableActionsCell className="text-right">
                <ArchivableRowMenu
                  busy={actions.isBusy(entry.id)}
                  archived={entry.archived}
                  onEdit={() => actions.onEdit(entry)}
                  onSetArchived={(archived) => actions.onSetArchived(entry, archived)}
                />
              </TableActionsCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** Phone cards with every column's information. */
export function TextBlocksCards({ entries, actions, isOptimistic }: TextBlockListProps) {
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
            <p className="text-xs text-muted-foreground">{TEXT_BLOCK_KIND_LABELS[entry.kind]}</p>
            <p className="line-clamp-2 text-sm text-muted-foreground">{entry.body}</p>
            {entry.archived && (
              <StatusPill domain="archive" state="archived">
                Archiviert
              </StatusPill>
            )}
          </div>
          <ListRowActions>
            <ArchivableRowMenu
              busy={actions.isBusy(entry.id)}
              archived={entry.archived}
              onEdit={() => actions.onEdit(entry)}
              onSetArchived={(archived) => actions.onSetArchived(entry, archived)}
            />
          </ListRowActions>
        </ListRow>
      ))}
    </div>
  );
}
