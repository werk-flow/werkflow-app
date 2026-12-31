'use client';

import { CheckCircle2, Ellipsis, Hammer, PackageCheck, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { InventoryLocation, JobMaterialLine } from '@/lib/inventory/types';
import { openMaterialQuantity } from './job-material-dialog-model';
import { openPlannedQuantity, reservationPlaces } from './job-material-reservation-model';

export const lazyMaterialReservationDialog = lazyDialog(() =>
  import('./job-material-reservation-dialog').then((mod) => mod.JobMaterialReservationDialog),
);

export type MaterialCommands = {
  onTake: () => void;
  onUse: () => void;
  onReturn: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onReserve?: (() => void) | undefined;
};

type OfficeActions = {
  line: JobMaterialLine;
  locations: InventoryLocation[];
  /** The Lager could not be read: the actions stay, and their dialog names the failure and retries. */
  locationsUnknown: boolean;
  commands: MaterialCommands;
  isBusy: boolean;
};

// A take may shorten another line's reservation. Its limit is the stock on hand, not the free stock.
function canTakeMaterial(line: JobMaterialLine, locations: InventoryLocation[]) {
  return locations.some(
    (place) =>
      place.isActive && line.stockByPlace.some((stock) => stock.locationId === place.id && stock.onHand > 0),
  );
}

function ReservationCommand({ line, locations, locationsUnknown, commands: { onReserve } }: OfficeActions) {
  const held = line.reservations.length > 0;
  // Hidden while empty: without a hold or an open plan there is nothing to reserve or release.
  if (!onReserve || (!held && openPlannedQuantity(line) === 0)) return null;
  const missing = !held && !locationsUnknown && reservationPlaces(line, locations).length === 0;
  const label = held ? 'Reservierung ändern' : 'Reservieren';
  return (
    <DropdownMenuItem
      onSelect={onReserve}
      disabled={missing}
      onFocus={lazyMaterialReservationDialog.preload}
      onPointerEnter={lazyMaterialReservationDialog.preload}
    >
      <PackageCheck /> {missing ? 'Reservieren – kein freier Bestand' : label}
    </DropdownMenuItem>
  );
}

export function OfficeMaterialActions(props: OfficeActions) {
  const { line, locations, locationsUnknown, commands, isBusy } = props;
  const open = openMaterialQuantity(line) > 0;
  const take = locationsUnknown || canTakeMaterial(line, locations);
  return (
    <div className="flex shrink-0">
      {(open || take) && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          label={open ? 'Verbraucht' : 'Entnahme buchen'}
          onClick={open ? commands.onUse : commands.onTake}
          disabled={isBusy}
        >
          {open ? <Hammer /> : <CheckCircle2 />}
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            label={`Aktionen für ${line.itemName}`}
            disabled={isBusy}
          >
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {open && take && (
            <DropdownMenuItem onSelect={commands.onTake}>
              <CheckCircle2 /> Entnahme buchen
            </DropdownMenuItem>
          )}
          {open && (locationsUnknown || locations.some((place) => place.isActive)) && (
            <DropdownMenuItem onSelect={commands.onReturn}>
              <RotateCcw /> Zurücklegen
            </DropdownMenuItem>
          )}
          <ReservationCommand {...props} />
          <DropdownMenuItem onSelect={commands.onEdit}>
            <Pencil /> Position bearbeiten
          </DropdownMenuItem>
          {line.usedQuantity === 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={commands.onDelete}>
                <Trash2 /> Plan entfernen
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
