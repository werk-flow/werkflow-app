'use client';

import type { ReactElement } from 'react';
import { Warehouse } from 'lucide-react';

import { Section } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Spinner } from '@/components/ui/spinner';
import { isServerRow, withPendingDraft } from '@/lib/inventory/pending-drafts';
import {
  formatInventoryQuantity,
  INVENTORY_LOCATION_TYPE_LABELS,
  type InventoryLocation,
  type InventoryLocationType,
  type InventoryOverviewItem,
} from '@/lib/inventory/types';
import { unconfirmedMarker } from '@/lib/ui/unconfirmed';
import { cn } from '@/lib/utils';
import { canTransfer, TransferStockButton } from './inventory-item-row-parts';
import { LocationsFrame, StockRow } from './inventory-parts';
import { useStockCountStartButton } from './stock-count-start-button';

export type PendingLocationDraft = {
  confirmedId: string | null;
  name: string;
  locationType: InventoryLocationType;
};

type LocationsViewProps = {
  locations: InventoryLocation[];
  items: InventoryOverviewItem[];
  itemCounts: Record<string, number>;
  pendingDraft: PendingLocationDraft | null;
  transferLocations: InventoryLocation[];
  onCreate: () => void;
};

export function LocationsView({
  locations,
  items,
  itemCounts,
  pendingDraft,
  transferLocations,
  onCreate,
}: LocationsViewProps): ReactElement {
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
    <LocationsFrame
      create={
        <Button variant="outline" onClick={onCreate}>
          <Warehouse aria-hidden="true" />
          Lager anlegen
        </Button>
      }
    >
      {shownLocations.map((location) =>
        isServerRow(location) ? (
          <LocationSection
            key={location.id}
            location={location}
            transferLocations={transferLocations}
            items={items}
            itemCount={itemCounts[location.id] ?? 0}
          />
        ) : (
          <PendingLocation key="pending-location" location={location} />
        ),
      )}
    </LocationsFrame>
  );
}

/** A Lager whose create is still in flight. */
function PendingLocation({ location }: { location: PendingLocationDraft }): ReactElement {
  return (
    <div
      {...unconfirmedMarker(true)}
      role="status"
      aria-label="Lager wird angelegt"
      className="min-w-0 opacity-70"
    >
      <Section
        title={location.name}
        icon={Warehouse}
        note={INVENTORY_LOCATION_TYPE_LABELS[location.locationType]}
        state={{ kind: 'ready', content: <Spinner className="text-muted-foreground" /> }}
      />
    </div>
  );
}

type StockAtPlace = InventoryOverviewItem['stockByLocation'][number];

/** On hand at the place, and what is reserved and still available there. */
function PlaceQuantity({ stock, unit }: { stock: StockAtPlace; unit: string }): ReactElement {
  const amount = (quantity: number) => formatInventoryQuantity(quantity, unit, 3);
  const { quantityOnHand, reservedQuantity } = stock;
  return (
    <div className={cn('md:text-right', reservedQuantity > 0 && 'md:w-44')}>
      {amount(quantityOnHand)}
      {reservedQuantity > 0 && (
        <p className="text-xs text-muted-foreground">
          <span className="inline-block">{amount(reservedQuantity)} reserviert</span> ·{' '}
          <span className="inline-block">{amount(quantityOnHand - reservedQuantity)} verfügbar</span>
        </p>
      )}
    </div>
  );
}

/** One Lager with its article count and a preview of the articles stored there. */
function LocationSection({
  location,
  items,
  itemCount,
  transferLocations,
}: Pick<LocationsViewProps, 'items' | 'transferLocations'> & {
  location: InventoryLocation;
  itemCount: number;
}): ReactElement {
  const count = useStockCountStartButton(location);
  return (
    <Section
      title={location.name}
      icon={Warehouse}
      count={`${itemCount.toLocaleString('de-DE')} Artikel`}
      note={INVENTORY_LOCATION_TYPE_LABELS[location.locationType]}
      {...(location.isActive && { action: count.button })}
      state={{
        kind: 'ready',
        content: (
          <>
            {count.error}
            {itemCount === 0 ? (
              <EmptyState
                size="compact"
                title="Keine Artikel in diesem Lager."
                reason="Hier ist nichts eingelagert."
                nextStep="Bestand buchst du am Artikel über „Bestand ändern“."
              />
            ) : (
              <PlacePreview {...{ location, items, itemCount, transferLocations }} />
            )}
          </>
        ),
      }}
    />
  );
}

/** One article's stock at one place, with the way to move it, named by whichever of the two is not known yet. */
export function PlaceStockRow({
  name,
  item,
  stock,
  locations,
}: {
  name: string;
  item: InventoryOverviewItem;
  stock: InventoryOverviewItem['stockByLocation'][number];
  locations: InventoryLocation[];
}): ReactElement {
  return (
    <StockRow
      name={name}
      quantity={<PlaceQuantity stock={stock} unit={item.unit} />}
      action={
        canTransfer(item, stock.locationId, locations) && (
          <TransferStockButton item={item} locations={locations} fromLocationId={stock.locationId} />
        )
      }
    />
  );
}

/** The server sends six articles per Lager; the count is complete. */
function PlacePreview({
  location,
  items,
  itemCount,
  transferLocations,
}: Pick<LocationsViewProps, 'items' | 'transferLocations'> & {
  location: InventoryLocation;
  itemCount: number;
}): ReactElement {
  const stocked = items
    .flatMap((item) => {
      const stock = item.stockByLocation.find((entry) => entry.locationId === location.id);
      return stock ? [{ item, stock }] : [];
    })
    .sort((left, right) => left.item.name.localeCompare(right.item.name, 'de'))
    .slice(0, 6);
  const further = itemCount - stocked.length;
  return (
    <div className="divide-y">
      {stocked.map(({ item, stock }) => (
        <PlaceStockRow
          key={item.id}
          name={item.name}
          item={item}
          stock={stock}
          locations={transferLocations}
        />
      ))}
      {further > 0 && (
        <p className="py-3.5 text-action text-muted-foreground">
          und {further.toLocaleString('de-DE')} {further === 1 ? 'weiterer' : 'weitere'} Artikel
        </p>
      )}
    </div>
  );
}
