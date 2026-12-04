'use client';

import { useState, type ReactNode, type ComponentProps } from 'react';
import { MoreHorizontal, Pencil, SlidersHorizontal } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { InlinePending } from '@/components/ui/inline-pending';
import { TableCell } from '@/components/ui/table';
import { formatAvailableQuantity } from '@/lib/inventory/stock-facts';
import type { InventoryLocation, InventoryOverviewItem } from '@/lib/inventory/types';
import {
  formatInventoryQuantity,
  INVENTORY_ITEM_TYPE_LABELS,
  INVENTORY_STOCK_STATUS_LABELS,
} from '@/lib/inventory/types';
import { isInventoryUnitCode } from '@/lib/inventory/units';
import { cn } from '@/lib/utils';
import type { PendingItemDraft } from './inventory-form-state';
import { itemTypeClasses, stockStatusClasses, WARNING_BADGE_CLASSES } from './inventory-row-format';
import { InventoryTransferDialog } from './inventory-transfer-dialog';

type ItemRowActions = {
  onEdit: (item: InventoryOverviewItem) => void;
  onAdjust: (item: InventoryOverviewItem) => void;
};

/** Marks an article saved before the unit list with a unit outside it; its edit asks for a unit. */
function UnitCheckBadge({ unit }: { unit: string }) {
  if (isInventoryUnitCode(unit)) return null;
  return (
    <Badge variant="outline" className={cn('shrink-0', WARNING_BADGE_CLASSES)}>
      Einheit prüfen
    </Badge>
  );
}

/** The mobile card content of a stored item. */
export function InventoryItemCardBody({
  item,
  busy,
  locations,
}: {
  item: InventoryOverviewItem;
  /** The item's dialog edit is still settling. */
  busy: boolean;
  locations: InventoryLocation[];
}) {
  return (
    <div className="min-w-0 flex-1 space-y-1">
      <div className="flex items-center gap-2">
        <p className="min-w-0 truncate text-sm font-medium">{item.name}</p>
        <InlinePending active={busy} />
        <UnitCheckBadge unit={item.unit} />
        <Badge variant="outline" className={cn('shrink-0', stockStatusClasses(item.stockStatus))}>
          {INVENTORY_STOCK_STATUS_LABELS[item.stockStatus]}
        </Badge>
      </div>
      <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
        <span>{INVENTORY_ITEM_TYPE_LABELS[item.itemType]}</span>
        {item.internalSku && <span>SKU {item.internalSku}</span>}
        {item.categoryName && <span>{item.categoryName}</span>}
      </div>
      <p className="text-xs tabular-nums">
        <span className={cn('font-medium', item.shortfallQuantity > 0 && 'text-destructive')}>
          {item.shortfallQuantity > 0
            ? formatAvailableQuantity(item, item.unit)
            : `${formatAvailableQuantity(item, item.unit)} verfügbar`}
        </span>
        <span className="text-muted-foreground">
          {' '}
          · Bestand {formatInventoryQuantity(item.totalOnHand, item.unit, 3)}
          {item.reservedQuantity > 0 &&
            ` · Reserviert ${formatInventoryQuantity(item.reservedQuantity, item.unit, 3)}`}{' '}
          · Offen geplant {formatInventoryQuantity(item.plannedQuantity, item.unit, 3)}
        </span>
      </p>
      <StockPlaces item={item} locations={locations} />
    </div>
  );
}

/** The mobile card content of an item that is still being created. */
export function PendingItemCardBody({ item, label }: { item: PendingItemDraft; label: string }) {
  return (
    <div className="min-w-0 flex-1 space-y-1">
      <div className="flex items-center gap-2">
        <InlinePending active label={label} />
        <p className="min-w-0 truncate text-sm font-medium">{item.name}</p>
      </div>
      <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
        <span>{INVENTORY_ITEM_TYPE_LABELS[item.itemType]}</span>
        {item.internalSku && <span>SKU {item.internalSku}</span>}
      </div>
      <p className="text-xs tabular-nums text-muted-foreground">
        Bestand {formatInventoryQuantity(item.quantity, item.unit)}
        {item.locationName && ` · ${item.locationName}`}
      </p>
    </div>
  );
}

/** The desktop table cells of a stored item, in column order. */
export function InventoryItemCells({
  item,
  busy,
  onEdit,
  onAdjust,
  locations,
}: ItemRowActions & {
  item: InventoryOverviewItem;
  busy: boolean;
  locations: InventoryLocation[];
}) {
  return (
    <>
      <TableCell>
        <div className="min-w-48">
          <div className="flex items-center gap-2">
            <p className="font-medium">{item.name}</p>
            <InlinePending active={busy} />
            <UnitCheckBadge unit={item.unit} />
          </div>
          <div className="mt-1 flex flex-wrap gap-2 text-xs text-muted-foreground">
            {item.internalSku && <span>SKU {item.internalSku}</span>}
            {item.primaryBarcode && <span>Barcode {item.primaryBarcode}</span>}
            {item.categoryName && <span>{item.categoryName}</span>}
          </div>
        </div>
      </TableCell>
      <TableCell>
        <Badge variant="secondary" className={itemTypeClasses(item.itemType)}>
          {INVENTORY_ITEM_TYPE_LABELS[item.itemType]}
        </Badge>
      </TableCell>
      <TableCell>
        <StockPlaces item={item} locations={locations} />
      </TableCell>
      <TableCell className="text-right tabular-nums">
        {formatInventoryQuantity(item.totalOnHand, item.unit, 3)}
      </TableCell>
      <TableCell className="text-right tabular-nums text-muted-foreground">
        {formatInventoryQuantity(item.reservedQuantity, item.unit, 3)}
      </TableCell>
      <TableCell className="text-right tabular-nums text-muted-foreground">
        {formatInventoryQuantity(item.plannedQuantity, item.unit, 3)}
      </TableCell>
      <TableCell
        className={cn(
          'text-right tabular-nums font-medium',
          item.shortfallQuantity > 0 && 'text-destructive',
        )}
      >
        {formatAvailableQuantity(item, item.unit)}
      </TableCell>
      <TableCell>
        <Badge variant="outline" className={stockStatusClasses(item.stockStatus)}>
          {INVENTORY_STOCK_STATUS_LABELS[item.stockStatus]}
        </Badge>
      </TableCell>
      <TableCell>
        <ItemActionsMenu item={item} onEdit={onEdit} onAdjust={onAdjust} />
      </TableCell>
    </>
  );
}

/** The known cell values of an item that is still being created, by column id. */
export function pendingItemRowCells(item: PendingItemDraft): Partial<Record<string, ReactNode>> {
  return {
    name: (
      <div className="min-w-48">
        <p className="font-medium">{item.name}</p>
        {item.internalSku && <p className="mt-1 text-xs text-muted-foreground">SKU {item.internalSku}</p>}
      </div>
    ),
    type: (
      <Badge variant="secondary" className={itemTypeClasses(item.itemType)}>
        {INVENTORY_ITEM_TYPE_LABELS[item.itemType]}
      </Badge>
    ),
    location: item.locationName ? (
      <span className="text-xs">
        <span className="font-medium">{item.locationName}</span>{' '}
        <span className="text-muted-foreground">{formatInventoryQuantity(item.quantity, item.unit)}</span>
      </span>
    ) : (
      <span className="text-muted-foreground">-</span>
    ),
    onHand: <span className="ml-auto tabular-nums">{formatInventoryQuantity(item.quantity, item.unit)}</span>,
    reserved: (
      <span className="ml-auto tabular-nums text-muted-foreground">
        {formatInventoryQuantity(0, item.unit)}
      </span>
    ),
    planned: (
      <span className="ml-auto tabular-nums text-muted-foreground">
        {formatInventoryQuantity(0, item.unit)}
      </span>
    ),
    available: (
      <span className="ml-auto tabular-nums font-medium">
        {formatInventoryQuantity(item.quantity, item.unit)}
      </span>
    ),
  };
}

export function ItemActionsMenu({
  item,
  onEdit,
  onAdjust,
}: ItemRowActions & { item: InventoryOverviewItem }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="size-8 shrink-0">
          <MoreHorizontal className="size-4" />
          <span className="sr-only">Aktionen</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => onAdjust(item)}>
          <SlidersHorizontal className="mr-2 size-4" />
          Bestand ändern
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onEdit(item)}>
          <Pencil className="mr-2 size-4" />
          Bearbeiten
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A stock row presets its own place, while every active place remains a destination. */
export function TransferStockButton({
  item,
  locations,
  fromLocationId,
}: {
  item: ComponentProps<typeof InventoryTransferDialog>['item'];
  locations: ComponentProps<typeof InventoryTransferDialog>['locations'];
  fromLocationId: string;
}) {
  const [open, setOpen] = useState(false);
  if (!locations.some((location) => location.isActive && location.id !== fromLocationId)) return null;
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        Umlagern
      </Button>
      {open && (
        <InventoryTransferDialog
          open={open}
          onOpenChange={setOpen}
          item={item}
          locations={locations}
          fromLocationId={fromLocationId}
        />
      )}
    </>
  );
}

function StockPlaces({ item, locations }: { item: InventoryOverviewItem; locations: InventoryLocation[] }) {
  return (
    <div className="space-y-2">
      {item.stockByLocation.map((stock) => (
        <div key={stock.locationId} className="flex flex-wrap items-center gap-2 text-xs">
          <span>
            {stock.locationName} {formatInventoryQuantity(stock.quantityOnHand, item.unit, 3)}
            {stock.reservedQuantity > 0 && (
              <span className="text-muted-foreground">
                {' '}
                · {formatInventoryQuantity(stock.reservedQuantity, item.unit, 3)} reserviert ·{' '}
                {formatInventoryQuantity(stock.quantityOnHand - stock.reservedQuantity, item.unit, 3)}{' '}
                verfügbar
              </span>
            )}
          </span>
          {item.isActive &&
            item.trackQuantity &&
            locations.some((location) => location.id === stock.locationId && location.isActive) && (
              <TransferStockButton item={item} locations={locations} fromLocationId={stock.locationId} />
            )}
        </div>
      ))}
    </div>
  );
}
