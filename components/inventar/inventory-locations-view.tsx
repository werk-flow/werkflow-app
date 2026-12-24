'use client';

import { TransferStockButton } from './inventory-item-row-parts';
import { Warehouse } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { isServerRow, withPendingDraft } from '@/lib/inventory/pending-drafts';
import {
  formatInventoryQuantity,
  INVENTORY_LOCATION_TYPE_LABELS,
  type InventoryLocation,
  type InventoryLocationType,
  type InventoryOverviewItem,
} from '@/lib/inventory/types';
import { Spinner } from '@/components/ui/spinner';
import { unconfirmedMarker } from '@/lib/ui/unconfirmed';
import { StockCountStartButton } from './stock-count-start-button';

export type PendingLocationDraft = {
  confirmedId: string | null;
  name: string;
  locationType: InventoryLocationType;
};

export function LocationsView({
  locations,
  items,
  itemCounts,
  pendingDraft,
  transferLocations,
  onCreate,
}: {
  locations: InventoryLocation[];
  items: InventoryOverviewItem[];
  itemCounts: Record<string, number>;
  pendingDraft: PendingLocationDraft | null;
  transferLocations: InventoryLocation[];
  onCreate: () => void;
}) {
  const shownLocations = withPendingDraft(locations, pendingDraft);
  if (shownLocations.length === 0) {
    return (
      <EmptyState
        title="Noch keine Lager"
        reason="Ohne Lager weiß WerkFlow nicht, wo dein Bestand liegt. Auch ein Fahrzeug zählt."
        action={
          <Button variant="outline" onClick={onCreate}>
            Erstes Lager anlegen
          </Button>
        }
      />
    );
  }
  return (
    <div className="space-y-4">
      <div className="flex md:justify-end">
        <Button variant="outline" onClick={onCreate}>
          <Warehouse aria-hidden="true" />
          Lager anlegen
        </Button>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        {shownLocations.map((location) =>
          isServerRow(location) ? (
            <LocationCard
              key={location.id}
              location={location}
              transferLocations={transferLocations}
              items={items}
              itemCount={itemCounts[location.id] ?? 0}
            />
          ) : (
            <PendingLocationCard key="pending-location" location={location} />
          ),
        )}
      </div>
    </div>
  );
}

/** The card of a Lager whose create is still in flight. */
function PendingLocationCard({ location }: { location: PendingLocationDraft }) {
  return (
    <div
      {...unconfirmedMarker(true)}
      role="status"
      aria-label="Lager wird angelegt"
      className="min-w-0 rounded-lg border bg-card p-4 opacity-70"
    >
      <div className="flex items-center gap-2">
        <Spinner className="text-muted-foreground" />
        <Warehouse className="size-4 text-muted-foreground" />
        <h2 className="font-semibold">{location.name}</h2>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        {INVENTORY_LOCATION_TYPE_LABELS[location.locationType]}
      </p>
    </div>
  );
}

/** On hand at the place, and what is reserved and still available there. */
function placeStockText(
  stock: { quantityOnHand: number; reservedQuantity: number } | undefined,
  unit: string,
): string {
  const onHand = stock?.quantityOnHand ?? 0;
  const reserved = stock?.reservedQuantity ?? 0;
  const text = formatInventoryQuantity(onHand, unit, 3);
  if (reserved <= 0) return text;
  return `${text} · ${formatInventoryQuantity(reserved, unit, 3)} reserviert · ${formatInventoryQuantity(onHand - reserved, unit, 3)} verfügbar`;
}

const NO_ITEMS = (
  <EmptyState
    size="compact"
    title="Keine Artikel in diesem Lager."
    reason="Hier ist nichts eingelagert."
    nextStep="Bestand buchst du am Artikel über „Bestand ändern“."
  />
);

/** One Lager with its item count and a preview of the items stored there. */
function LocationCard({
  location,
  items,
  itemCount,
  transferLocations,
}: {
  location: InventoryLocation;
  items: InventoryOverviewItem[];
  itemCount: number;
  transferLocations: InventoryLocation[];
}) {
  const locationItems = items
    .filter((item) => item.stockByLocation.some((stock) => stock.locationId === location.id))
    .sort((left, right) => left.name.localeCompare(right.name, 'de'));
  // The server sends a six-item preview per location; the count is complete.
  const previewItems = locationItems.slice(0, 6);
  const furtherItemCount = itemCount - previewItems.length;
  return (
    <div
      className="min-w-0 rounded-lg border bg-card p-4"
      role="region"
      aria-labelledby={`inventory-location-${location.id}`}
    >
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Warehouse className="size-4 shrink-0 text-muted-foreground" />
            <h2 id={`inventory-location-${location.id}`} className="min-w-0 font-semibold wrap-anywhere">
              {location.name}
            </h2>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {INVENTORY_LOCATION_TYPE_LABELS[location.locationType]}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          <Badge variant="secondary">{itemCount} Artikel</Badge>
          <StockCountStartButton locationId={location.id} locationName={location.name} />
        </div>
      </div>
      <div className="mb-3 rounded-md bg-panel px-3 py-2 text-sm">
        Artikel in diesem Lager:{' '}
        <span className="font-medium tabular-nums">{itemCount.toLocaleString('de-DE')}</span>
      </div>
      {itemCount === 0 ? (
        NO_ITEMS
      ) : (
        <div className="divide-y rounded-md border">
          {previewItems.map((item) => {
            const stock = item.stockByLocation.find((entry) => entry.locationId === location.id);
            return (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-sm"
              >
                <span className="min-w-0 truncate font-medium">{item.name}</span>
                <span className="min-w-0 tabular-nums text-muted-foreground wrap-anywhere">
                  {placeStockText(stock, item.unit)}
                </span>
                {item.isActive && item.trackQuantity && location.isActive && (
                  <TransferStockButton
                    item={item}
                    locations={transferLocations}
                    fromLocationId={location.id}
                  />
                )}
              </div>
            );
          })}
          {furtherItemCount > 0 ? (
            <p className="px-3 py-2 text-sm text-muted-foreground">
              und {furtherItemCount.toLocaleString('de-DE')} weitere Artikel
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}
