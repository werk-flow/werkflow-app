'use client';

import { CheckCircle2, Hammer, RotateCcw } from 'lucide-react';

import { MaterialMarker, RecordRow } from '@/components/shared/record-rows';
import { OfficeMaterialActions, type MaterialCommands } from './office-material-actions';
import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { ReactElement } from 'react';
import { TextLink } from '@/components/ui/text-link';
import { unitShortLabelOrStored } from '@/lib/inventory/article-terms-format';
import { canReceivePurchaseOrder, PURCHASE_ORDER_STATE_LABELS } from '@/lib/inventory/order-schemas';
import type { InventoryLocation, JobMaterialLine } from '@/lib/inventory/types';
import {
  formatInventoryQuantity,
  INVENTORY_ITEM_TYPE_LABELS,
  JOB_MATERIAL_STATUS_LABELS,
} from '@/lib/inventory/types';
import { openMaterialQuantity } from './job-material-dialog-model';
import { ARCHIVED_PLACE } from './job-material-reservation-model';
import { officeQuantityFacts, materialQuantityPills } from './material-movement-pill';

type MaterialRow = {
  line: JobMaterialLine;
  isAdminOrManager: boolean;
  pending: ReactElement | null;
  locations: InventoryLocation[];
} & ({ readOnly: true } | ({ readOnly?: boolean } & MaterialCommands));

export function materialLineRow(props: MaterialRow) {
  const { line, isAdminOrManager, pending, locations } = props;
  const controls = props.readOnly ? null : props;
  if (isAdminOrManager) {
    const supply = materialSupply(line);
    // Projects show both their own lines and read-only lines inherited from jobs.
    const jobRow = line.jobId !== null && !props.readOnly;
    return (
      <div key={line.id} data-testid="job-material-line" className="border-b wrap-anywhere last:border-b-0">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <RecordRow
              kind="quantity"
              title={line.itemName}
              quantity={officeQuantity(line)}
              status={supply ?? movementStatus(line, true)}
            />
          </div>
          {pending}
          {controls && (
            <OfficeMaterialActions line={line} locations={locations} commands={controls} isBusy={!!pending} />
          )}
        </div>
        {officeMaterialDetails(line, locations, { showMovement: !!supply, jobRow })}
      </div>
    );
  }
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
          {materialOrigin(line, locations)}
        </div>
        {controls && fieldMaterialActions(controls, !!pending, openMaterialQuantity(line))}
      </div>
    </div>
  );
}

function movementStatus(line: JobMaterialLine, wrap = false) {
  return (
    <StatusPill domain="jobMaterial" state={line.status} wrap={wrap}>
      {JOB_MATERIAL_STATUS_LABELS[line.status]}
    </StatusPill>
  );
}

function materialSupply(line: JobMaterialLine) {
  if (line.reservations.length) return <MaterialMarker name="reserved">Reserviert</MaterialMarker>;
  if (line.order && canReceivePurchaseOrder(line.order.state))
    return <MaterialMarker name="ordered">{PURCHASE_ORDER_STATE_LABELS[line.order.state]}</MaterialMarker>;
  return null;
}

function officeQuantity(line: JobMaterialLine) {
  return formatInventoryQuantity(
    line.plannedQuantity || line.takenQuantity,
    unitShortLabelOrStored(line.unit),
    3,
  );
}

type OfficeDetails = { showMovement: boolean; jobRow: boolean };

function officeMaterialDetails(line: JobMaterialLine, locations: InventoryLocation[], office: OfficeDetails) {
  const plan =
    !office.jobRow &&
    line.plannedQuantity > 0 &&
    line.takenQuantity > 0 &&
    'Bedarf ' + formatInventoryQuantity(line.plannedQuantity, line.unit, 3);
  const { booked, billable } = officeQuantityFacts(line);
  const details = office.jobRow ? booked : [plan, booked, billable].filter(Boolean).join(' · ');
  return (
    <div
      className={
        office.jobRow
          ? '-mt-1 flex flex-wrap items-baseline gap-x-3 pb-1 text-xs text-muted-foreground'
          : 'pb-2 text-xs text-muted-foreground'
      }
    >
      {(line.isUnplanned || line.reservationShortened) && (
        <div className="flex flex-wrap gap-2">{materialExceptions(line)}</div>
      )}
      {details && <p className="tabular-nums">{details}</p>}
      {office.jobRow && billable && <p className="tabular-nums">{billable}</p>}
      {materialOrigin(line, locations, office)}
    </div>
  );
}

function materialExceptions(line: JobMaterialLine) {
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

function materialOrigin(line: JobMaterialLine, locations: InventoryLocation[], office?: OfficeDetails) {
  const detailClass = office?.jobRow ? 'tabular-nums' : 'mt-1 text-xs text-muted-foreground';
  const reservationUnit = office?.jobRow ? unitShortLabelOrStored(line.unit) : line.unit;
  return (
    <>
      <p className={office ? undefined : 'mt-2 text-xs text-muted-foreground'}>
        {office?.showMovement && JOB_MATERIAL_STATUS_LABELS[line.status] + ' · '}
        {`${INVENTORY_ITEM_TYPE_LABELS[line.itemType]} · Lager: ${line.preferredLocationName ?? 'Nicht festgelegt'}`}
      </p>
      {line.order && (
        <p className={detailClass}>
          {`Bestellt bei ${line.order.supplierName} · `}
          {(!office?.showMovement || line.reservations.length > 0) &&
            PURCHASE_ORDER_STATE_LABELS[line.order.state] + ' · '}
          {line.order.orderedQuantity !== null &&
            `${new Intl.NumberFormat('de-DE', { maximumFractionDigits: 3 }).format(line.order.receivedQuantity)} von ${formatInventoryQuantity(line.order.orderedQuantity, line.unit, 3)} geliefert · `}
          <TextLink href={`/inventar/bestellungen/${line.order.orderId}`}>Bestellung öffnen</TextLink>
        </p>
      )}
      {line.reservations.length > 0 && (
        <p className={detailClass}>
          Reserviert:{' '}
          {line.reservations
            .map(
              (reservation) =>
                `${formatInventoryQuantity(reservation.quantity, reservationUnit, 3)} in ${
                  locations.find((location) => location.id === reservation.locationId)?.name ?? ARCHIVED_PLACE
                }`,
            )
            .join(', ')}
        </p>
      )}
      {line.notes && (
        <p className={office?.jobRow ? 'w-full' : 'mt-2 text-xs text-muted-foreground'}>{line.notes}</p>
      )}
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
      <Button variant="outline" size="sm" onClick={onTake} disabled={isBusy}>
        <CheckCircle2 />
        Entnahme buchen
      </Button>
      <Button variant="outline" size="sm" onClick={onUse} disabled={isBusy || stillOpen <= 0}>
        <Hammer />
        Verbraucht
      </Button>
      <Button variant="outline" size="sm" onClick={onReturn} disabled={isBusy || stillOpen <= 0}>
        <RotateCcw />
        Zurücklegen
      </Button>
    </div>
  );
}
