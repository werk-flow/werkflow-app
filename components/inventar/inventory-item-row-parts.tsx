'use client';

import { Fragment, useState, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import { MoreHorizontal, Pencil, SlidersHorizontal } from 'lucide-react';

import { ListResultRow } from '@/components/shared/list-rows';
import { Badge, StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { InlinePending } from '@/components/ui/inline-pending';
import { TableActionsCell } from '@/components/ui/row-actions';
import { TableCell } from '@/components/ui/table';
import { formatAvailableQuantity } from '@/lib/inventory/stock-facts';
import type { InventoryItemType, InventoryLocation, InventoryOverviewItem } from '@/lib/inventory/types';
import {
  formatInventoryQuantity,
  INVENTORY_ITEM_TYPE_LABELS,
  INVENTORY_STOCK_STATUS_LABELS,
} from '@/lib/inventory/types';
import { isInventoryUnitCode } from '@/lib/inventory/units';
import { cn } from '@/lib/utils';
import type { PendingItemDraft } from './inventory-form-state';
import { ITEM_COLUMN_CLASS } from './inventory-table-columns';
import { InventoryTransferDialog } from './inventory-transfer-dialog';
import { PreviewRowTitle } from './row-preview';
import type { RowPreview } from './use-row-preview';

type ItemRowActions = {
  onEdit: (item: InventoryOverviewItem) => void;
  onAdjust: (item: InventoryOverviewItem) => void;
};

type ItemRowProps = ItemRowActions & {
  item: InventoryOverviewItem;
  /** The item's dialog edit is still settling. */
  busy: boolean;
  locations: InventoryLocation[];
};

/** Marks an article saved before the unit list with a unit outside it; its edit asks for a unit. */
export function UnitCheckBadge({ unit }: { unit: string }) {
  if (isInventoryUnitCode(unit)) return null;
  return (
    <StatusPill domain="articleUnit" state="check">
      Einheit prüfen
    </StatusPill>
  );
}

/** What names an article beside its name; what it lacks is left out. */
export function itemIdentifiers(item: InventoryOverviewItem): string[] {
  return [
    item.internalSku && `SKU ${item.internalSku}`,
    item.primaryBarcode && `Barcode ${item.primaryBarcode}`,
    item.categoryName,
  ].filter((value): value is string => Boolean(value));
}

export function StockStatusPill({ item }: { item: InventoryOverviewItem }) {
  return (
    <StatusPill domain="stock" state={item.stockStatus}>
      {INVENTORY_STOCK_STATUS_LABELS[item.stockStatus]}
    </StatusPill>
  );
}

/** A stored item on a phone. */
export function InventoryItemPhoneRow({
  item,
  busy,
  locations,
  onEdit,
  onAdjust,
}: ItemRowProps): ReactElement {
  const available = formatAvailableQuantity(item, item.unit);
  const amounts = [
    ['Bestand', item.totalOnHand],
    ['Reserviert', item.reservedQuantity],
    ['Offen geplant', item.plannedQuantity],
  ] as const;
  return (
    <div role="group" aria-label={item.name}>
      <ListResultRow
        title={item.name}
        status={
          <>
            <InlinePending active={busy} />
            <StockStatusPill item={item} />
          </>
        }
        meta={
          <>
            <UnitCheckBadge unit={item.unit} />
            <span className="wrap-anywhere">
              {[INVENTORY_ITEM_TYPE_LABELS[item.itemType], ...itemIdentifiers(item)].join(' · ')}
            </span>
            <span className="basis-full tabular-nums">
              <span className="font-medium text-foreground">
                {item.shortfallQuantity > 0 ? available : `${available} verfügbar`}
              </span>
              {amounts.map(([label, quantity]) => (
                <Fragment key={label}>
                  {' · '}
                  <span className="inline-block">
                    {label} {formatInventoryQuantity(quantity, item.unit, 3)}
                  </span>
                </Fragment>
              ))}
            </span>
          </>
        }
        actions={<ItemActionsMenu item={item} onEdit={onEdit} onAdjust={onAdjust} />}
      >
        <div className="-mt-1.5 pb-3.5">
          <StockPlaces item={item} locations={locations} />
        </div>
      </ListResultRow>
    </div>
  );
}

/** An item on a phone that is still being created. */
export function PendingItemPhoneRow({ item, label }: { item: PendingItemDraft; label: string }) {
  return (
    <div role="status" aria-label={label}>
      <ListResultRow
        pending
        title={item.name}
        meta={
          <>
            <span className="wrap-anywhere">
              {INVENTORY_ITEM_TYPE_LABELS[item.itemType]}
              {item.internalSku && ` · SKU ${item.internalSku}`}
            </span>
            <span className="basis-full tabular-nums">
              Bestand {formatInventoryQuantity(item.quantity, item.unit)}
              {item.locationName && ` · ${item.locationName}`}
            </span>
          </>
        }
      />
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
  preview,
}: ItemRowProps & { preview: RowPreview }) {
  const identifiers = itemIdentifiers(item);
  const beside = preview.openId !== undefined;
  return (
    <>
      <TableCell identity>
        <div className="flex items-center gap-2">
          <PreviewRowTitle id={item.id} name={item.name} preview={preview} />
          <InlinePending active={busy} />
          <UnitCheckBadge unit={item.unit} />
        </div>
        <TableItemMeta type={item.itemType} identifiers={identifiers} beside={beside} />
      </TableCell>
      {!beside && (
        <TableCell className={ITEM_COLUMN_CLASS.wideOnly}>
          <Badge variant="muted">{INVENTORY_ITEM_TYPE_LABELS[item.itemType]}</Badge>
        </TableCell>
      )}
      <TableCell className={ITEM_COLUMN_CLASS.location}>
        <StockPlaces item={item} locations={locations} className="max-2xl:flex-nowrap" />
      </TableCell>
      <TableCell numeric className={cn(ITEM_COLUMN_CLASS.onHand, 'max-2xl:whitespace-normal')}>
        <TableOnHand
          quantity={item.totalOnHand}
          reserved={item.reservedQuantity}
          unit={item.unit}
          beside={beside}
        />
      </TableCell>
      {!beside && (
        <TableCell numeric className={cn(ITEM_COLUMN_CLASS.wideOnly, 'text-muted-foreground')}>
          {formatInventoryQuantity(item.reservedQuantity, item.unit, 3)}
        </TableCell>
      )}
      <TableCell numeric className="text-muted-foreground max-2xl:whitespace-normal">
        {formatInventoryQuantity(item.plannedQuantity, item.unit, 3)}
      </TableCell>
      <TableCell numeric className={cn(ITEM_COLUMN_CLASS.available, 'font-medium whitespace-normal')}>
        {item.shortfallQuantity > 0 && 'Fehlmenge '}
        <span className="inline-block">
          {formatInventoryQuantity(item.shortfallQuantity || item.availableQuantity, item.unit, 3)}
        </span>
      </TableCell>
      <TableCell>
        <StockStatusPill item={item} />
      </TableCell>
      <TableActionsCell className="sm:[@media(hover:hover)_and_(pointer:fine)]:opacity-0 sm:group-hover:opacity-100 group-focus-within:opacity-100">
        <ItemActionsMenu item={item} onEdit={onEdit} onAdjust={onAdjust} />
      </TableActionsCell>
    </>
  );
}

/** The line below a name in the table; without its own column the type leads it. */
function TableItemMeta({
  type,
  identifiers,
  beside,
}: {
  type: InventoryItemType;
  identifiers: string[];
  beside: boolean;
}) {
  const typeClass = beside ? undefined : ITEM_COLUMN_CLASS.withoutOwnColumn;
  return (
    <p className={cn('text-xs text-muted-foreground wrap-anywhere', identifiers.length === 0 && typeClass)}>
      <span className={typeClass}>
        {INVENTORY_ITEM_TYPE_LABELS[type]}
        {identifiers.length > 0 && ' · '}
      </span>
      {identifiers.join(' · ')}
    </p>
  );
}

/** The stock in the table; without its own column the reserved amount follows below. */
function TableOnHand({
  quantity,
  reserved,
  unit,
  beside,
}: {
  quantity: number;
  reserved: number;
  unit: string;
  beside: boolean;
}) {
  return (
    <>
      {formatInventoryQuantity(quantity, unit, 3)}
      <p className={cn('text-xs text-muted-foreground', !beside && ITEM_COLUMN_CLASS.withoutOwnColumn)}>
        {formatInventoryQuantity(reserved, unit, 3)} reserviert
      </p>
    </>
  );
}

/** The known cell values of an item that is still being created, by column id. */
export function pendingItemRowCells(
  item: PendingItemDraft,
  beside: boolean,
): Partial<Record<string, ReactNode>> {
  return {
    name: (
      <div>
        <p className="font-semibold wrap-anywhere leading-tight">{item.name}</p>
        <TableItemMeta
          type={item.itemType}
          identifiers={item.internalSku ? [`SKU ${item.internalSku}`] : []}
          beside={beside}
        />
      </div>
    ),
    type: <Badge variant="muted">{INVENTORY_ITEM_TYPE_LABELS[item.itemType]}</Badge>,
    location: item.locationName ? (
      <span className="text-xs">
        <span className="font-medium">{item.locationName}</span>{' '}
        <span className="text-muted-foreground">{formatInventoryQuantity(item.quantity, item.unit)}</span>
      </span>
    ) : (
      <span className="text-muted-foreground">-</span>
    ),
    onHand: (
      <div className="ml-auto">
        <TableOnHand quantity={item.quantity} reserved={0} unit={item.unit} beside={beside} />
      </div>
    ),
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
        <Button variant="ghost" size="icon" label="Aktionen" className="shrink-0">
          <MoreHorizontal className="size-4" />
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

/** Only counted stock of an active article leaves an active place. */
export function canTransfer(
  item: Pick<InventoryOverviewItem, 'isActive' | 'trackQuantity'>,
  locationId: string,
  locations: readonly InventoryLocation[],
): boolean {
  return (
    item.isActive &&
    item.trackQuantity &&
    locations.some((location) => location.id === locationId && location.isActive)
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

function StockPlaces({
  item,
  locations,
  className,
}: {
  item: InventoryOverviewItem;
  locations: InventoryLocation[];
  className?: string;
}) {
  if (item.stockByLocation.length === 0)
    return <p className="text-xs text-muted-foreground">In keinem Lager</p>;
  return (
    <div className="space-y-2">
      {item.stockByLocation.map((stock) => (
        <div key={stock.locationId} className={cn('flex flex-wrap items-center gap-2 text-xs', className)}>
          <span>
            {stock.locationName}{' '}
            <span className="inline-block">
              {formatInventoryQuantity(stock.quantityOnHand, item.unit, 3)}
            </span>
            {stock.reservedQuantity > 0 && (
              <span className="text-muted-foreground">
                {' '}
                · {formatInventoryQuantity(stock.reservedQuantity, item.unit, 3)} reserviert ·{' '}
                {formatInventoryQuantity(stock.quantityOnHand - stock.reservedQuantity, item.unit, 3)}{' '}
                verfügbar
              </span>
            )}
          </span>
          {canTransfer(item, stock.locationId, locations) && (
            <TransferStockButton item={item} locations={locations} fromLocationId={stock.locationId} />
          )}
        </div>
      ))}
    </div>
  );
}
