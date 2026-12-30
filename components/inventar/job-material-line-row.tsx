'use client';

import { CheckCircle2, Hammer, PackageCheck, Pencil, RotateCcw, Trash2 } from 'lucide-react';

import { lazyDialog } from '@/components/shared/lazy-dialog';
import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { ReactElement } from 'react';
import { TextLink } from '@/components/ui/text-link';
import { PURCHASE_ORDER_STATE_LABELS } from '@/lib/inventory/order-schemas';
import type { InventoryLocation, JobMaterialLine } from '@/lib/inventory/types';
import {
  formatInventoryQuantity,
  INVENTORY_ITEM_TYPE_LABELS,
  JOB_MATERIAL_STATUS_LABELS,
} from '@/lib/inventory/types';
import { openMaterialQuantity } from './job-material-dialog-model';
import { ARCHIVED_PLACE, openPlannedQuantity } from './job-material-reservation-model';
import { materialQuantityPills } from './material-movement-pill';

// Only Admin and Büro reserve (`lab.field.cold-start`).
export const lazyMaterialReservationDialog = lazyDialog(() =>
  import('./job-material-reservation-dialog').then((mod) => mod.JobMaterialReservationDialog),
);

export function materialLineRow({
  line,
  isAdminOrManager,
  showBillableData = isAdminOrManager,
  pending,
  locations,
  locationsUnknown = false,
  readOnly = false,
  onTake,
  onUse,
  onReturn,
  onEdit,
  onDelete,
  onReserve,
}: {
  line: JobMaterialLine;
  isAdminOrManager: boolean;
  showBillableData?: boolean;
  /** This line's own action is in flight or settling; other lines stay usable. */
  pending: ReactElement | null;
  locations: InventoryLocation[];
  /** The Lager could not be read: no Lager is no answer, and the dialog says why. */
  locationsUnknown?: boolean;
  readOnly?: boolean;
  onTake: () => void;
  onUse: () => void;
  onReturn: () => void;
  onEdit: () => void;
  onDelete: () => void;
  /** The office's reservation of a planned line; omitted where the line is read-only. */
  onReserve?: (() => void) | undefined;
}) {
  const stillOpen = openMaterialQuantity(line);

  return (
    <div key={line.id} className="border-b py-3 last:border-b-0" data-testid="job-material-line">
      {/* The line sits in a half-width column on detail pages, so its actions always stand below the text. */}
      <div className="flex flex-col gap-3">
        {materialLineSummary({ line, pending, showBillableData, locations, locationsUnknown })}

        {!readOnly &&
          jobMaterialLineActions({
            isAdminOrManager,
            isBusy: pending !== null,
            hasLocation: locations.length > 0 || locationsUnknown,
            stillOpen,
            onTake,
            onUse,
            onReturn,
            onEdit,
            onDelete,
            onReserve: isAdminOrManager && openPlannedQuantity(line) > 0 ? onReserve : undefined,
          })}
      </div>
    </div>
  );
}

/** The line's item, status, booked quantities and Lager. */
function materialLineSummary({
  line,
  pending,
  showBillableData,
  locations,
  locationsUnknown,
}: {
  line: JobMaterialLine;
  pending: ReactElement | null;
  showBillableData: boolean;
  locations: InventoryLocation[];
  locationsUnknown: boolean;
}) {
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-medium wrap-anywhere">{line.itemName}</p>
        {pending}
        <StatusPill domain="jobMaterial" state={line.status}>
          {JOB_MATERIAL_STATUS_LABELS[line.status]}
        </StatusPill>
        {line.isUnplanned && (
          <StatusPill domain="jobMaterialTake" state="unplanned">
            Direkt entnommen
          </StatusPill>
        )}
        {line.reservationShortened && (
          <StatusPill domain="jobMaterialTake" state="reservation_shortened">
            Reservierung gekürzt
          </StatusPill>
        )}
      </div>
      {materialQuantityPills({
        unit: line.unit,
        plannedQuantity: line.plannedQuantity,
        takenQuantity: line.takenQuantity,
        usedQuantity: line.usedQuantity,
        returnedQuantity: line.returnedQuantity,
        billableQuantity: showBillableData ? line.billableQuantity : null,
      })}
      <p className="mt-2 text-xs text-muted-foreground">
        {`${INVENTORY_ITEM_TYPE_LABELS[line.itemType]} · Lager: ${line.preferredLocationName ?? 'Nicht festgelegt'}`}
      </p>
      {line.order && (
        <p className="mt-1 text-xs text-muted-foreground">
          {`Bestellt bei ${line.order.supplierName} · ${PURCHASE_ORDER_STATE_LABELS[line.order.state]} · `}
          {line.order.orderedQuantity !== null &&
            `${new Intl.NumberFormat('de-DE', { maximumFractionDigits: 3 }).format(line.order.receivedQuantity)} von ${formatInventoryQuantity(line.order.orderedQuantity, line.unit, 3)} geliefert · `}
          <TextLink href={`/inventar/bestellungen/${line.order.orderId}`}>Bestellung öffnen</TextLink>
        </p>
      )}
      {line.reservations.length > 0 && (
        <p className="mt-1 text-xs text-muted-foreground">
          Reserviert:{' '}
          {line.reservations
            .map((reservation) => {
              const quantity = formatInventoryQuantity(reservation.quantity, line.unit, 3);
              if (locationsUnknown) return quantity;
              const place = locations.find((location) => location.id === reservation.locationId);
              return `${quantity} in ${place?.name ?? ARCHIVED_PLACE}`;
            })
            .join(', ')}
        </p>
      )}
      {line.notes && <p className="mt-2 text-xs text-muted-foreground">{line.notes}</p>}
    </div>
  );
}

/** Take, use, return, and for the office edit and remove; a busy line keeps them disabled. */
function jobMaterialLineActions({
  isAdminOrManager,
  isBusy,
  hasLocation,
  stillOpen,
  onTake,
  onUse,
  onReturn,
  onEdit,
  onDelete,
  onReserve,
}: {
  isAdminOrManager: boolean;
  isBusy: boolean;
  /** Without a Lager there is nowhere to book from or return to. */
  hasLocation: boolean;
  /** Taken and neither used nor returned yet. */
  stillOpen: number;
  onTake: () => void;
  onUse: () => void;
  onReturn: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onReserve: (() => void) | undefined;
}) {
  const canReturn = stillOpen > 0 && (hasLocation || !isAdminOrManager);
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        variant="outline"
        size="sm"
        onClick={onTake}
        disabled={isBusy || (isAdminOrManager && !hasLocation)}
      >
        <CheckCircle2 />
        Entnahme buchen
      </Button>
      <Button variant="outline" size="sm" onClick={onUse} disabled={isBusy || stillOpen <= 0}>
        <Hammer />
        Verbraucht
      </Button>
      <Button variant="outline" size="sm" onClick={onReturn} disabled={isBusy || !canReturn}>
        <RotateCcw />
        Zurücklegen
      </Button>
      {onReserve && (
        <Button
          variant="outline"
          size="sm"
          onClick={onReserve}
          onPointerEnter={lazyMaterialReservationDialog.preload}
          onFocus={lazyMaterialReservationDialog.preload}
          disabled={isBusy}
        >
          <PackageCheck />
          Reservieren
        </Button>
      )}
      {isAdminOrManager && <OfficeLineActions isBusy={isBusy} onEdit={onEdit} onDelete={onDelete} />}
    </div>
  );
}

/** The office's edit and remove of a line; the two icons wrap together. */
function OfficeLineActions({
  isBusy,
  onEdit,
  onDelete,
}: {
  isBusy: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="flex gap-2">
      <Button
        variant="ghost"
        size="icon"
        label="Position bearbeiten"
        className="text-muted-foreground"
        onClick={onEdit}
        disabled={isBusy}
      >
        <Pencil />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        label="Plan entfernen"
        className="text-muted-foreground hover:text-destructive"
        onClick={onDelete}
        disabled={isBusy}
      >
        <Trash2 />
      </Button>
    </div>
  );
}
