'use client';

import { CheckCircle2, Hammer, RotateCcw } from 'lucide-react';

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
import { ARCHIVED_PLACE } from './job-material-reservation-model';
import { materialQuantityPills } from './material-movement-pill';
import { materialSelectionIntent } from './lazy-material-selection-dialog';

export type MaterialCommands = {
  onTake: () => void;
  onUse: () => void;
  onReturn: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onReserve?: (() => void) | undefined;
};

export type MaterialRow = {
  line: JobMaterialLine;
  pending: ReactElement | null;
  locations: InventoryLocation[];
  /** The last Lager read failed: a Lager missing here is unknown, not archived, and the dialog says why. */
  locationsUnknown?: boolean;
} & ({ readOnly: true } | ({ readOnly?: boolean } & MaterialCommands));

/** A field worker's line. The office's stands in `office-material-line.tsx`, which no field worker downloads. */
export function fieldMaterialLine(props: MaterialRow) {
  const { line, pending, locations, locationsUnknown = false } = props;
  const controls = props.readOnly ? null : props;
  const holds = heldQuantities(line, locations, locationsUnknown);
  return (
    <div key={line.id} className="border-b py-3 last:border-b-0" data-testid="job-material-line">
      <div className="flex flex-col gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium wrap-anywhere">{line.itemName}</p>
            {pending}
            {movementStatus(line)}
            {materialExceptions(line)}
          </div>
          {materialQuantityPills(line)}
          {materialOrigin(line, holds)}
        </div>
        {controls && fieldMaterialActions(controls, !!pending, openMaterialQuantity(line))}
      </div>
    </div>
  );
}

export function movementStatus(line: JobMaterialLine, wrap = false) {
  return (
    <StatusPill domain="jobMaterial" state={line.status} wrap={wrap}>
      {JOB_MATERIAL_STATUS_LABELS[line.status]}
    </StatusPill>
  );
}

export function materialExceptions(line: JobMaterialLine) {
  return (
    <>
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
    </>
  );
}

/** What the line holds and in which Lager; a Lager no read names shows only its quantity. */
export function heldQuantities(
  line: JobMaterialLine,
  locations: InventoryLocation[],
  locationsUnknown: boolean,
) {
  return line.reservations
    .map((reservation) => {
      const quantity = formatInventoryQuantity(reservation.quantity, line.unit, 3);
      const place = locations.find((location) => location.id === reservation.locationId);
      return !place && locationsUnknown ? quantity : `${quantity} in ${place?.name ?? ARCHIVED_PLACE}`;
    })
    .join(', ');
}

export function materialOrigin(line: JobMaterialLine, holds: string, office?: { showMovement: boolean }) {
  return (
    <>
      <p className={office ? undefined : 'mt-2 text-xs text-muted-foreground'}>
        {office?.showMovement && JOB_MATERIAL_STATUS_LABELS[line.status] + ' · '}
        {`${INVENTORY_ITEM_TYPE_LABELS[line.itemType]} · Lager: ${line.preferredLocationName ?? 'Nicht festgelegt'}`}
      </p>
      {line.order && (
        <p className="mt-1 text-xs text-muted-foreground">
          {`Bestellt bei ${line.order.supplierName} · `}
          {(!office?.showMovement || line.reservations.length > 0) &&
            PURCHASE_ORDER_STATE_LABELS[line.order.state] + ' · '}
          {line.order.orderedQuantity !== null &&
            `${new Intl.NumberFormat('de-DE', { maximumFractionDigits: 3 }).format(line.order.receivedQuantity)} von ${formatInventoryQuantity(line.order.orderedQuantity, line.unit, 3)} geliefert · `}
          <TextLink href={`/inventar/bestellungen/${line.order.orderId}`}>Bestellung öffnen</TextLink>
        </p>
      )}
      {holds && <p className="mt-1 text-xs text-muted-foreground">Reserviert: {holds}</p>}
      {line.notes && <p className="mt-2 text-xs text-muted-foreground">{line.notes}</p>}
    </>
  );
}

function fieldMaterialActions(
  { onTake, onUse, onReturn }: MaterialCommands,
  isBusy: boolean,
  stillOpen: number,
) {
  return (
    <div className="flex flex-wrap gap-2">
      <Button {...materialSelectionIntent} variant="outline" size="sm" onClick={onTake} disabled={isBusy}>
        <CheckCircle2 />
        Entnahme buchen
      </Button>
      <Button
        {...materialSelectionIntent}
        variant="outline"
        size="sm"
        onClick={onUse}
        disabled={isBusy || stillOpen <= 0}
      >
        <Hammer />
        Verbraucht
      </Button>
      <Button
        {...materialSelectionIntent}
        variant="outline"
        size="sm"
        onClick={onReturn}
        disabled={isBusy || stillOpen <= 0}
      >
        <RotateCcw />
        Zurücklegen
      </Button>
    </div>
  );
}
