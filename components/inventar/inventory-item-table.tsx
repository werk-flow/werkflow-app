'use client';

import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { PendingRow } from '@/components/ui/pending-row';
import { ColumnsTableHeader } from '@/components/ui/skeleton-table';
import { Table, TableBody, TableRow } from '@/components/ui/table';
import { ListPageRows } from '@/components/shared/list-page-frame';
import {
  INVENTORY_ITEM_COLUMNS,
  ITEM_COLUMNS_BESIDE_PREVIEW,
} from '@/components/inventar/inventory-table-columns';
import { isServerRow, withPendingDraft } from '@/lib/inventory/pending-drafts';
import type { InventoryLocation, InventoryOverviewItem } from '@/lib/inventory/types';
import type { PendingItemDraft } from './inventory-form-state';
import {
  InventoryItemCells,
  InventoryItemPhoneRow,
  PendingItemPhoneRow,
  pendingItemRowCells,
} from './inventory-item-row-parts';
import type { RowPreview } from './use-row-preview';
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
  preview,
}: {
  list: ItemList;
  items: InventoryOverviewItem[];
  locations: InventoryLocation[];
  filters: ItemFilters;
  editing: ReturnType<typeof useInventoryEditing>;
  preview: RowPreview;
}) {
  return (
    <InventoryTable
      preview={preview}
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

function InventoryTable({
  empty,
  items,
  pendingDraft = null,
  isBusy,
  preview,
  ...actions
}: InventoryRowActions & {
  preview: RowPreview;
  empty: ReactElement;
  items: InventoryOverviewItem[];
  pendingDraft?: PendingItemDraft | null;
}) {
  const rows = withPendingDraft(items, pendingDraft);
  if (rows.length === 0) return empty;
  const beside = preview.openId !== undefined;
  const columns = beside ? ITEM_COLUMNS_BESIDE_PREVIEW : INVENTORY_ITEM_COLUMNS;
  return (
    <>
      <ListPageRows composed>
        {rows.map((item) =>
          isServerRow(item) ? (
            <InventoryItemPhoneRow key={item.id} item={item} busy={isBusy(item.id)} {...actions} />
          ) : (
            <PendingItemPhoneRow key="pending-item" item={item} label={PENDING_ITEM_LABEL} />
          ),
        )}
      </ListPageRows>
      <div className="hidden md:block">
        <Table list>
          <ColumnsTableHeader columns={columns} />
          <TableBody>
            {rows.map((item) =>
              isServerRow(item) ? (
                <TableRow key={item.id} className="group" open={preview.openId === item.id}>
                  <InventoryItemCells item={item} busy={isBusy(item.id)} preview={preview} {...actions} />
                </TableRow>
              ) : (
                <PendingRow
                  key="pending-item"
                  columns={columns}
                  label={PENDING_ITEM_LABEL}
                  cells={pendingItemRowCells(item, beside)}
                />
              ),
            )}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
