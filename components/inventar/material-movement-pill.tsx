import { StatusPill } from '@/components/ui/badge';
import { formatInventoryQuantity } from '@/lib/inventory/types';
import { openMaterialQuantity } from './job-material-dialog-model';

/**
 * A material line's quantities. A take is the normal course of a job, so
 * the booked facts read as one plain line („5 m entnommen · 3 m verbraucht ·
 * 2 m zurück“), never as a shortage. Once something was used or returned,
 * what is still neither reads „noch offen“.
 */
export function MaterialQuantityPills({
  unit,
  plannedQuantity,
  takenQuantity,
  usedQuantity,
  returnedQuantity,
  billableQuantity,
}: {
  unit: string;
  plannedQuantity: number;
  takenQuantity: number;
  usedQuantity: number;
  returnedQuantity: number;
  /** Null for a reader who must not see the billable quantity. */
  billableQuantity: number | null;
}) {
  const openQuantity = openMaterialQuantity({ takenQuantity, usedQuantity, returnedQuantity });
  const facts = [
    takenQuantity > 0 && `${formatInventoryQuantity(takenQuantity, unit)} entnommen`,
    usedQuantity > 0 && `${formatInventoryQuantity(usedQuantity, unit)} verbraucht`,
    returnedQuantity > 0 && `${formatInventoryQuantity(returnedQuantity, unit)} zurück`,
    (usedQuantity > 0 || returnedQuantity > 0) &&
      openQuantity > 0 &&
      `${formatInventoryQuantity(openQuantity, unit)} noch offen`,
  ].filter((fact) => typeof fact === 'string');
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {plannedQuantity > 0 && (
        <StatusPill domain="materialQuantity" state="planned" size="sm">
          <span className="tabular-nums">Bedarf {formatInventoryQuantity(plannedQuantity, unit)}</span>
        </StatusPill>
      )}
      {facts.length > 0 && (
        <StatusPill domain="materialQuantity" state="booked" size="sm" wrap>
          <span className="tabular-nums">{facts.join(' · ')}</span>
        </StatusPill>
      )}
      {billableQuantity !== null && billableQuantity > 0 && (
        <StatusPill domain="materialQuantity" state="billable" size="sm">
          <span className="tabular-nums">Abrechenbar {formatInventoryQuantity(billableQuantity, unit)}</span>
        </StatusPill>
      )}
    </div>
  );
}
