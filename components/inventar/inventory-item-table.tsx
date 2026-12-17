'use client';

import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ListRow } from '@/components/ui/list-row';
import { PendingRow } from '@/components/ui/pending-row';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { INVENTORY_ITEM_COLUMNS } from '@/components/inventar/inventory-table-columns';
import { isServerRow, withPendingDraft } from '@/lib/inventory/pending-drafts';
import type { InventoryLocation, InventoryOverviewItem } from '@/lib/inventory/types';
import type { PendingItemDraft } from './inventory-form-state';
import {
  InventoryItemCardBody,
  InventoryItemCells,
  ItemActionsMenu,
  PendingItemCardBody,
  pendingItemRowCells,
} from './inventory-item-row-parts';
import type { useInventoryEditing } from './use-inventory-editing';
import type { InventoryFilters } from './use-inventory-filters';

type ItemList = 'all' | 'planned';
type ItemFilters = Pick<InventoryFilters, 'itemsFiltered' | 'resetItemFilters'>;

/** An item tab, every item or the material planned on jobs, with the empty state of its list. */
export function InventoryItemsTab({
  list,
  items,
  locations,
  filters,
  editing,
}: {
  list: ItemList;
  items: InventoryOverviewItem[];
  locations: InventoryLocation[];
  filters: ItemFilters;
  editing: ReturnType<typeof useInventoryEditing>;
}) {
  return (
    <InventoryTable
      empty={<InventoryItemsEmpty list={list} filters={filters} onCreate={editing.item.openCreate} />}
      locations={locations}
      items={items}
      pendingDraft={list === 'all' ? editing.item.pendingDraft : null}
      isBusy={editing.isItemBusy}
      onEdit={editing.item.openEdit}
      onAdjust={editing.stock.open}
    />
  );
}

/** A search or filter without a match resets; otherwise the list has nothing yet. */
function InventoryItemsEmpty({
  list,
  filters,
  onCreate,
}: {
  list: ItemList;
  filters: ItemFilters;
  onCreate: () => void;
}) {
  if (filters.itemsFiltered)
    return (
      <EmptyState
        title="Keine Artikel gefunden"
        reason={
          list === 'all'
            ? 'Zu Suche und Filtern passt kein Artikel.'
            : 'Zu Suche und Filtern passt kein eingeplanter Artikel.'
        }
        onReset={filters.resetItemFilters}
      />
    );
  return list === 'all' ? (
    <EmptyState
      title="Noch keine Artikel"
      reason="Dein Inventar ist noch leer."
      action={
        <Button variant="outline" onClick={onCreate}>
          Ersten Artikel anlegen
        </Button>
      }
    />
  ) : (
    <EmptyState
      title="Kein Material eingeplant"
      reason="Kein Auftrag hat Material geplant, das noch auf die Entnahme wartet."
      nextStep="Material planst du im Auftrag unter „Material“."
    />
  );
}

const PENDING_ITEM_LABEL = 'Artikel wird angelegt';

type InventoryRowActions = {
  locations: InventoryLocation[];
  /** The row whose dialog edit is still settling shows an inline indicator. */
  isBusy: (itemId: string) => boolean;
  onEdit: (item: InventoryOverviewItem) => void;
  onAdjust: (item: InventoryOverviewItem) => void;
};

type InventoryTableRows = InventoryRowActions & {
  rows: Array<InventoryOverviewItem | PendingItemDraft>;
  /** The empty state both layouts show for no rows. */
  empty: ReactElement;
};

function InventoryTable({
  empty,
  items,
  pendingDraft = null,
  isBusy,
  onEdit,
  onAdjust,
  locations,
}: InventoryRowActions & {
  empty: ReactElement;
  items: InventoryOverviewItem[];
  pendingDraft?: PendingItemDraft | null;
}) {
  const rows = withPendingDraft(items, pendingDraft);

  return (
    <>
      <InventoryItemCards
        empty={empty}
        rows={rows}
        locations={locations}
        isBusy={isBusy}
        onEdit={onEdit}
        onAdjust={onAdjust}
      />
      <InventoryItemsDesktopTable
        empty={empty}
        rows={rows}
        locations={locations}
        isBusy={isBusy}
        onEdit={onEdit}
        onAdjust={onAdjust}
      />
    </>
  );
}

function InventoryItemCards({ empty, rows, isBusy, onEdit, onAdjust, locations }: InventoryTableRows) {
  return (
    <div className="space-y-2 md:hidden">
      {rows.length === 0
        ? empty
        : rows.map((item) =>
            isServerRow(item) ? (
              <ListRow key={item.id} className="items-start">
                <InventoryItemCardBody locations={locations} item={item} busy={isBusy(item.id)} />
                <ItemActionsMenu item={item} onEdit={onEdit} onAdjust={onAdjust} />
              </ListRow>
            ) : (
              <ListRow
                key="pending-item"
                unconfirmed
                role="status"
                aria-label={PENDING_ITEM_LABEL}
                className="items-start opacity-70"
              >
                <PendingItemCardBody item={item} label={PENDING_ITEM_LABEL} />
              </ListRow>
            ),
          )}
    </div>
  );
}

function InventoryItemsDesktopTable({
  empty,
  rows,
  isBusy,
  onEdit,
  onAdjust,
  locations,
}: InventoryTableRows) {
  return (
    <div className="hidden overflow-hidden rounded-lg border bg-card md:block">
      <Table>
        <TableHeader>
          <TableRow>
            {INVENTORY_ITEM_COLUMNS.map((column) => (
              <TableHead key={column.id} className={column.className} numeric={column.numeric}>
                {column.header}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={INVENTORY_ITEM_COLUMNS.length}>{empty}</TableCell>
            </TableRow>
          ) : (
            rows.map((item) =>
              isServerRow(item) ? (
                <TableRow key={item.id}>
                  <InventoryItemCells
                    item={item}
                    locations={locations}
                    busy={isBusy(item.id)}
                    onEdit={onEdit}
                    onAdjust={onAdjust}
                  />
                </TableRow>
              ) : (
                <PendingRow
                  key="pending-item"
                  columns={INVENTORY_ITEM_COLUMNS}
                  label={PENDING_ITEM_LABEL}
                  cells={pendingItemRowCells(item)}
                />
              ),
            )
          )}
        </TableBody>
      </Table>
    </div>
  );
}
