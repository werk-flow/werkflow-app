'use client';

import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { PendingRow } from '@/components/ui/pending-row';
import { TableRow } from '@/components/ui/table';
import { ListPageRows } from '@/components/shared/list-page-frame';
import { ArticleTable, INVENTORY_ITEM_COLUMNS } from '@/components/inventar/inventory-table-columns';
import { isServerRow, withPendingDraft } from '@/lib/inventory/pending-drafts';
import type { InventoryLocation, InventoryOverviewItem } from '@/lib/inventory/types';
import {
  InventoryItemCells,
  type InventoryPreview,
  InventoryItemPhoneRow,
  PendingItemPhoneRow,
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
  preview,
}: {
  list: ItemList;
  items: InventoryOverviewItem[];
  locations: InventoryLocation[];
  filters: ItemFilters;
  preview: InventoryPreview;
  editing: ReturnType<typeof useInventoryEditing>;
}) {
  const pendingDraft = list === 'all' ? editing.item.pendingDraft : null;
  const {
    isItemBusy,
    item: { openEdit, openCreate },
    stock: { open: adjustStock },
  } = editing;
  const rows = withPendingDraft(items, pendingDraft);
  if (rows.length === 0) return <InventoryItemsEmpty list={list} filters={filters} onCreate={openCreate} />;
  return (
    <>
      <ListPageRows composed>
        {rows.map((item) =>
          isServerRow(item) ? (
            <InventoryItemPhoneRow
              key={item.id}
              item={item}
              busy={isItemBusy(item.id)}
              locations={locations}
              onEdit={openEdit}
              onAdjust={adjustStock}
            />
          ) : (
            <PendingItemPhoneRow key="pending-item" item={item} label={PENDING_ITEM_LABEL} />
          ),
        )}
      </ListPageRows>
      <ArticleTable>
        {rows.map((item) =>
          isServerRow(item) ? (
            <TableRow key={item.id} className="group" open={preview?.id === item.id}>
              <InventoryItemCells
                preview={preview}
                item={item}
                busy={isItemBusy(item.id)}
                locations={locations}
                onEdit={openEdit}
                onAdjust={adjustStock}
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
        )}
      </ArticleTable>
    </>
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
      reason="Für Aufträge und Projekte steht keine Materialentnahme mehr aus."
      nextStep="Material planst du im Auftrag oder Projekt unter „Material“."
    />
  );
}

const PENDING_ITEM_LABEL = 'Artikel wird angelegt';
