'use client';

import type { ReactElement } from 'react';

import { ListPreview } from '@/components/shared/list-rows';
import { Section } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import {
  formatInventoryQuantity,
  INVENTORY_ITEM_TYPE_LABELS,
  type InventoryLocation,
  type InventoryOverviewItem,
} from '@/lib/inventory/types';
import { cn } from '@/lib/utils';
import { itemIdentifiers, StockStatusPill, UnitCheckBadge } from './inventory-item-row-parts';
import { PlaceStockRow } from './inventory-locations-view';
import { ClosePreviewButton } from './row-preview';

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
