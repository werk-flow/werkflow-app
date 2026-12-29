'use client';

import { useMemo, type ReactNode } from 'react';
import { useRowPreview } from '@/components/shared/list-preview';
import { ListPreview } from '@/components/shared/list-rows';
import { Button } from '@/components/ui/button';
import { TextLink } from '@/components/ui/text-link';
import type { PurchaseOrderListRow } from '@/lib/inventory/order-schemas';
import {
  formatInventoryQuantity,
  INVENTORY_ITEM_TYPE_LABELS,
  type InventoryOverviewItem,
} from '@/lib/inventory/types';
import { formatGermanDate } from '@/lib/utils';
import { itemIdentifiers, PlaceQuantity, StockStatusPill, UnitCheckBadge } from './inventory-item-row-parts';
import type { OfficeRead } from './inventory-read';
import { OrderTarget, positionCount, PurchaseOrderStateBadge } from './order-state-badge';
import { InventoryFacts, InventoryDetail, ArticlePreviewHeading } from './inventory-parts';
import type { useInventoryEditing } from './use-inventory-editing';

type Editing = ReturnType<typeof useInventoryEditing>;
type Row = InventoryOverviewItem | PurchaseOrderListRow;

/** Both the table and the pane resolve their records from the current page, never from a saved copy. */
export function useInventoryPreview(data: OfficeRead, editing: Editing, stale: boolean, busy: boolean) {
  const {
    overview: { items, page },
    orders,
    readKey,
  } = data;
  const pageItems = useMemo(() => {
    const byId = new Map(items.map((item) => [item.id, item]));
    return page.ids.flatMap((id) => {
      const item = byId.get(id);
      return item ? [item] : [];
    });
  }, [items, page.ids]);
  const tab = page.query.tab;
  const rows =
    tab === 'orders' && orders?.status === 'loaded'
      ? orders.rows
      : tab === 'all' || tab === 'planned'
        ? pageItems
        : null;
  const { current, opener, preview: choose, close } = useRowPreview<Row>(rows, (row) => row.id, readKey);
  const preview = choose && { id: current?.id, opener, choose };
  const detail = current && (
    <InventoryDetail busy={busy} stale={stale || data.ordersStale}>
      {'stockByLocation' in current ? (
        <ArticlePreview item={current} editing={editing} close={close} />
      ) : (
        <OrderPreview order={current} close={close} />
      )}
    </InventoryDetail>
  );
  return { pageItems, preview, detail };
}

function ArticlePreview({
  item,
  editing,
  close,
}: {
  item: InventoryOverviewItem;
  editing: Editing;
  close: () => void;
}) {
  const amount = (quantity: number) => formatInventoryQuantity(quantity, item.unit, 3);
  const busy = editing.isItemBusy(item.id);
  return (
    <ListPreview
      title={item.name}
      heading={<ArticlePreviewHeading label={INVENTORY_ITEM_TYPE_LABELS[item.itemType]} close={close} />}
      meta={
        <>
          <StockStatusPill item={item} />
          <UnitCheckBadge unit={item.unit} />
          {itemIdentifiers(item).join(' · ')}
        </>
      }
      facts={
        <InventoryFacts
          entries={[
            ['Bestand', amount(item.totalOnHand)],
            ['Reserviert', amount(item.reservedQuantity)],
            ['Offen geplant', amount(item.plannedQuantity)],
            item.shortfallQuantity > 0
              ? ['Fehlmenge', amount(item.shortfallQuantity)]
              : ['Verfügbar', amount(item.availableQuantity)],
            ...item.stockByLocation.map<readonly [string, ReactNode]>((stock) => [
              stock.locationName,
              <PlaceQuantity key={stock.locationId} stock={stock} unit={item.unit} />,
            ]),
          ]}
        />
      }
    >
      <Button variant="outline" size="sm" disabled={busy} onClick={() => editing.stock.open(item)}>
        Bestand ändern
      </Button>
      <Button variant="outline" size="sm" disabled={busy} onClick={() => editing.item.openEdit(item)}>
        Bearbeiten
      </Button>
    </ListPreview>
  );
}

export function orderHref(order: PurchaseOrderListRow) {
  return `/inventar/bestellungen/${order.id}`;
}

function OrderPreview({ order, close }: { order: PurchaseOrderListRow; close: () => void }) {
  return (
    <ListPreview
      title={order.supplierName}
      number={order.supplierOrderNumber ?? 'Bestellung'}
      href={orderHref(order)}
      onClose={close}
      meta={
        <>
          <PurchaseOrderStateBadge state={order.state} />
          {positionCount(order.lineCount)}
        </>
      }
    >
      <InventoryFacts
        entries={[
          [
            'Für',
            <TextLink key="target" href={order.target.href} prefetch={false}>
              <OrderTarget target={order.target} />
            </TextLink>,
          ],
          ['Kommission', order.kommission ?? '—'],
          ['Angelegt', formatGermanDate(order.createdAt)],
        ]}
      />
    </ListPreview>
  );
}
