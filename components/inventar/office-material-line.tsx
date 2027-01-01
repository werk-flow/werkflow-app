'use client';

import { MaterialMarker } from '@/components/shared/material-marker';
import { RecordRow } from '@/components/shared/record-rows';
import { unitShortLabelOrStored } from '@/lib/inventory/article-terms-format';
import { canReceivePurchaseOrder, PURCHASE_ORDER_STATE_LABELS } from '@/lib/inventory/order-schemas';
import type { JobMaterialLine } from '@/lib/inventory/types';
import { formatInventoryQuantity } from '@/lib/inventory/types';
import {
  heldQuantities,
  materialExceptions,
  materialOrigin,
  movementStatus,
  type MaterialRow,
} from './job-material-line-row';
import { officeBookedQuantities } from './material-movement-pill';
import { OfficeMaterialActions } from './office-material-actions';

/** The line Admin and Büro see: article, quantity and state in one row, with the action that fits. */
export function officeMaterialLine(props: MaterialRow) {
  const { line, pending, locations, locationsUnknown = false } = props;
  const controls = props.readOnly ? null : props;
  const holds = heldQuantities(line, locations, locationsUnknown);
  const supply = materialSupply(line);
  return (
    <div
      key={line.id}
      data-testid="job-material-line"
      className="border-b pb-2 wrap-anywhere last:border-b-0"
    >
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
          <OfficeMaterialActions
            line={line}
            locations={locations}
            locationsUnknown={locationsUnknown}
            commands={controls}
            isBusy={!!pending}
          />
        )}
      </div>
      {officeMaterialDetails(line, holds, !!supply)}
    </div>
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

function officeMaterialDetails(line: JobMaterialLine, holds: string, showMovement: boolean) {
  const plan =
    line.plannedQuantity > 0 &&
    line.takenQuantity > 0 &&
    'Bedarf ' + formatInventoryQuantity(line.plannedQuantity, line.unit, 3);
  const details = [plan, officeBookedQuantities(line)].filter(Boolean).join(' · ');
  return (
    <div className="text-xs text-muted-foreground">
      {(line.isUnplanned || line.reservationShortened) && (
        <div className="flex flex-wrap gap-2">{materialExceptions(line)}</div>
      )}
      {details && <p className="tabular-nums">{details}</p>}
      {materialOrigin(line, holds, { showMovement })}
    </div>
  );
}
