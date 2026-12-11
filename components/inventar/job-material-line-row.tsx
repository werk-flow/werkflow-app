'use client';

import { CheckCircle2, Hammer, PackageCheck, Pencil, RotateCcw, Trash2 } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { InlinePending } from '@/components/ui/inline-pending';
import { TextLink } from '@/components/ui/text-link';
import { PURCHASE_ORDER_STATE_LABELS } from '@/lib/inventory/order-schemas';
import type { InventoryLocation, JobMaterialLine } from '@/lib/inventory/types';
import {
  formatInventoryQuantity,
  INVENTORY_ITEM_TYPE_LABELS,
  JOB_MATERIAL_STATUS_LABELS,
} from '@/lib/inventory/types';
import { cn } from '@/lib/utils';
import { openMaterialQuantity } from './job-material-dialog-model';
import { ARCHIVED_PLACE, openPlannedQuantity } from './job-material-reservation-model';
import { WARNING_BADGE_CLASSES } from './inventory-row-format';
import { MaterialQuantityPills } from './material-movement-pill';

function statusClasses(status: JobMaterialLine['status']): string {
  switch (status) {
    case 'planned':
      return 'bg-info-soft text-info-soft-foreground';
    case 'partially_taken':
      return 'bg-warning-soft text-warning-soft-foreground';
    case 'taken':
      return 'bg-success-soft text-success-soft-foreground';
    case 'returned':
      return 'bg-success-soft text-success-soft-foreground';
    case 'cancelled':
      return 'bg-muted text-muted-foreground';
  }
}

export function MaterialLineRow({
  line,
  isAdminOrManager,
  showBillableData = isAdminOrManager,
  isBusy,
  locations,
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
  isBusy: boolean;
  locations: InventoryLocation[];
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
    <div className="@container rounded-md border bg-background p-3" data-testid="job-material-line">
      {/* The line sits in a half-width column on detail pages; it goes side by side only where its own width allows. */}
      <div className="flex flex-col gap-3 @2xl:flex-row @2xl:items-start @2xl:justify-between">
        <MaterialLineSummary
          line={line}
          isBusy={isBusy}
          showBillableData={showBillableData}
          locations={locations}
        />

        {!readOnly && (
          <JobMaterialLineActions
            isAdminOrManager={isAdminOrManager}
            isBusy={isBusy}
            locations={locations}
            stillOpen={stillOpen}
            onTake={onTake}
            onUse={onUse}
            onReturn={onReturn}
            onEdit={onEdit}
            onDelete={onDelete}
            onReserve={isAdminOrManager && openPlannedQuantity(line) > 0 ? onReserve : undefined}
          />
        )}
      </div>
    </div>
  );
}

/** The line's item, status, booked quantities and Lager. */
function MaterialLineSummary({
  line,
  isBusy,
  showBillableData,
  locations,
}: {
  line: JobMaterialLine;
  isBusy: boolean;
  showBillableData: boolean;
  locations: InventoryLocation[];
}) {
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-medium">{line.itemName}</p>
        <InlinePending active={isBusy} />
        <Badge variant="secondary" className="text-xs">
          {INVENTORY_ITEM_TYPE_LABELS[line.itemType]}
        </Badge>
        <Badge variant="secondary" className={statusClasses(line.status)}>
          {JOB_MATERIAL_STATUS_LABELS[line.status]}
        </Badge>
        {line.isUnplanned && (
          <Badge variant="outline" className="text-xs">
            Direkt entnommen
          </Badge>
        )}
        {line.reservationShortened && (
          <Badge variant="outline" className={cn('text-xs', WARNING_BADGE_CLASSES)}>
            Reservierung gekürzt
          </Badge>
        )}
      </div>
      <MaterialQuantityPills
        unit={line.unit}
        plannedQuantity={line.plannedQuantity}
        takenQuantity={line.takenQuantity}
        usedQuantity={line.usedQuantity}
        returnedQuantity={line.returnedQuantity}
        billableQuantity={showBillableData ? line.billableQuantity : null}
      />
      <p className="mt-2 text-xs text-muted-foreground">
        Lager: {line.preferredLocationName ?? 'Nicht festgelegt'}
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
            .map(
              (reservation) =>
                `${formatInventoryQuantity(reservation.quantity, line.unit, 3)} in ${
                  locations.find((location) => location.id === reservation.locationId)?.name ?? ARCHIVED_PLACE
                }`,
            )
            .join(', ')}
        </p>
      )}
      {line.notes && <p className="mt-2 text-xs text-muted-foreground">{line.notes}</p>}
    </div>
  );
}

/** Take, use, return, and for the office edit and remove; a busy line keeps them disabled. */
function JobMaterialLineActions({
  isAdminOrManager,
  isBusy,
  locations,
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
  locations: InventoryLocation[];
  /** Taken and neither used nor returned yet. */
  stillOpen: number;
  onTake: () => void;
  onUse: () => void;
  onReturn: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onReserve: (() => void) | undefined;
}) {
  const canReturn = stillOpen > 0 && (locations.length > 0 || !isAdminOrManager);
  return (
    <div className="flex shrink-0 flex-wrap gap-2">
      <Button
        variant="outline"
        size="sm"
        className={cn('gap-1', isAdminOrManager ? 'h-8' : 'min-h-11')}
        onClick={onTake}
        // eslint-disable-next-line ui/action-disabled-only-while-pending -- availability: without a stock location there is nowhere to book from
        disabled={isBusy || (isAdminOrManager && locations.length === 0)}
      >
        <CheckCircle2 className="size-3.5" />
        Entnahme buchen
      </Button>
      <Button
        variant="outline"
        size="sm"
        className={cn('gap-1', isAdminOrManager ? 'h-8' : 'min-h-11')}
        onClick={onUse}
        disabled={isBusy || stillOpen <= 0}
      >
        <Hammer className="size-3.5" />
        Verbraucht
      </Button>
      <Button
        variant="outline"
        size="sm"
        className={cn('gap-1', isAdminOrManager ? 'h-8' : 'min-h-11')}
        onClick={onReturn}
        // eslint-disable-next-line ui/action-disabled-only-while-pending -- availability: nothing taken out, or no stock location to return to
        disabled={isBusy || !canReturn}
      >
        <RotateCcw className="size-3.5" />
        Zurücklegen
      </Button>
      {onReserve && (
        <Button variant="outline" size="sm" className="h-8 gap-1" onClick={onReserve} disabled={isBusy}>
          <PackageCheck className="size-3.5" />
          Reservieren
        </Button>
      )}
      {isAdminOrManager && <OfficeLineActions isBusy={isBusy} onEdit={onEdit} onDelete={onDelete} />}
    </div>
  );
}

/** The office's edit and remove of a line. */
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
    <>
      <Button
        variant="ghost"
        size="icon"
        className="size-8 text-muted-foreground"
        onClick={onEdit}
        disabled={isBusy}
        title="Position bearbeiten"
      >
        <Pencil className="size-3.5" />
        <span className="sr-only">Position bearbeiten</span>
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="size-8 text-muted-foreground hover:text-destructive"
        onClick={onDelete}
        disabled={isBusy}
        title="Plan entfernen"
      >
        <Trash2 className="size-3.5" />
        <span className="sr-only">Plan entfernen</span>
      </Button>
    </>
  );
}
