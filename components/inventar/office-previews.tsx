'use client';

import type { ReactElement } from 'react';

import { ListPreview } from '@/components/shared/list-rows';
import { Section } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import { TextLink } from '@/components/ui/text-link';
import type { PurchaseOrderListRow } from '@/lib/inventory/order-schemas';
import { ORDER_TARGET_WORDS, orderHref } from '@/lib/inventory/order-target';
import {
  formatInventoryQuantity,
  INVENTORY_ITEM_TYPE_LABELS,
  type InventoryLocation,
  type InventoryOverviewItem,
} from '@/lib/inventory/types';
import { cn, formatGermanDate } from '@/lib/utils';
import { itemIdentifiers, StockStatusPill, UnitCheckBadge } from './inventory-item-row-parts';
import { PlaceStockRow } from './inventory-locations-view';
import { WholeNumbers } from './inventory-parts';
import { positionCount, PurchaseOrderStateBadge } from './order-state-badge';
import { ClosePreviewButton } from './row-preview';

// The two previews of the office's lists. Only a wide window shows them, so only it loads this module (`use-row-preview.tsx`).

/** What is there and what the open demand leaves of it. */
function Quantities({ item }: { item: InventoryOverviewItem }): ReactElement {
  const amounts: readonly (readonly [string, number])[] = [
    ['Bestand', item.totalOnHand],
    ['Reserviert', item.reservedQuantity],
    ['Offen geplant', item.plannedQuantity],
    item.shortfallQuantity > 0
      ? ['Fehlmenge', item.shortfallQuantity]
      : ['Verfügbar', item.availableQuantity],
  ];
  return (
    <dl className="mb-4.5 grid gap-1.5 rounded-lg bg-panel px-4 py-3.5 tabular-nums">
      {amounts.map(([label, quantity], index) => (
        <div
          key={label}
          className={cn('flex justify-between gap-4', index === amounts.length - 1 && 'font-semibold')}
        >
          <dt>{label}</dt>
          <dd>{formatInventoryQuantity(quantity, item.unit, 3)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** An article beside its list: its amounts, where they lie, and the two steps of its row. */
export function InventoryItemPreview({
  item,
  locations,
  onEdit,
  onAdjust,
  onClose,
}: {
  item: InventoryOverviewItem;
  locations: InventoryLocation[];
  onEdit: (item: InventoryOverviewItem) => void;
  onAdjust: (item: InventoryOverviewItem) => void;
  onClose: () => void;
}): ReactElement {
  const [number, ...identifiers] = itemIdentifiers(item);
  return (
    <div className="pt-1 pb-6">
      <ListPreview
        heading={
          <>
            <span className="min-w-0 flex-1 tabular-nums">{number}</span>
            <ClosePreviewButton onClose={onClose} />
          </>
        }
        title={item.name}
        meta={
          <>
            <StockStatusPill item={item} />
            <UnitCheckBadge unit={item.unit} />
            {[INVENTORY_ITEM_TYPE_LABELS[item.itemType], ...identifiers].join(' · ')}
          </>
        }
        facts={
          <>
            <Quantities item={item} />
            <Section
              title="Lager"
              count={item.stockByLocation.length}
              density="compact"
              state={{
                kind: 'ready',
                content:
                  item.stockByLocation.length === 0 ? (
                    <p className="text-muted-foreground">In keinem Lager</p>
                  ) : (
                    <div className="divide-y">
                      {item.stockByLocation.map((stock) => (
                        <PlaceStockRow
                          key={stock.locationId}
                          name={stock.locationName}
                          item={item}
                          stock={stock}
                          locations={locations}
                        />
                      ))}
                    </div>
                  ),
              }}
            />
          </>
        }
      >
        <Button type="button" variant="outline" size="sm" onClick={() => onAdjust(item)}>
          Bestand ändern
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => onEdit(item)}>
          Bearbeiten
        </Button>
      </ListPreview>
    </div>
  );
}

/** An order beside its list. Its lines and the receipt of its goods stay on its own page. */
export function OrderPreview({
  order,
  onClose,
}: {
  order: PurchaseOrderListRow;
  onClose: () => void;
}): ReactElement {
  const facts = [
    [ORDER_TARGET_WORDS[order.target.kind], <OrderTargetLink key="target" order={order} />],
    ['Kommission', order.kommission],
    ['Umfang', positionCount(order.lineCount)],
  ] as const;
  return (
    <ListPreview
      {...(order.supplierOrderNumber && { number: order.supplierOrderNumber })}
      href={orderHref(order.id)}
      onClose={onClose}
      title={`Bestellung bei ${order.supplierName}`}
      meta={
        <>
          <PurchaseOrderStateBadge state={order.state} />
          Angelegt am {formatGermanDate(order.createdAt)}
        </>
      }
    >
      <div className="text-sm wrap-anywhere">
        {facts.map(
          ([title, content]) =>
            content && (
              <div key={title} className="mb-4.5">
                <Section density="fact" title={title} state={{ kind: 'ready', content }} />
              </div>
            ),
        )}
      </div>
    </ListPreview>
  );
}

function OrderTargetLink({ order }: { order: PurchaseOrderListRow }): ReactElement {
  return (
    // Opening the preview reads nothing, so the target loads only when somebody goes there.
    <TextLink href={order.target.href} prefetch={false}>
      <WholeNumbers text={order.target.label} />
    </TextLink>
  );
}
