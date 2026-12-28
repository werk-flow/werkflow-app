import { StatusPill } from '@/components/ui/badge';
import { formatInventoryQuantity } from '@/lib/inventory/types';
import { openMaterialQuantity } from './job-material-dialog-model';

/**
 * A material line's quantities. A take is the normal course of a job, so
 * the booked facts read as one plain line („5 m entnommen · 3 m verbraucht ·
 * 2 m zurück“), never as a shortage. Once something was used or returned,
 * what is still neither reads „noch offen“.
 */
type MaterialAmounts = {
  unit: string;
  plannedQuantity: number;
  takenQuantity: number;
  usedQuantity: number;
  returnedQuantity: number;
};

function bookedMaterialFacts(
  { unit, takenQuantity, usedQuantity, returnedQuantity }: MaterialAmounts,
  digits?: number,
) {
  const openQuantity = openMaterialQuantity({ takenQuantity, usedQuantity, returnedQuantity });
  const facts = [
    takenQuantity > 0 && `${formatInventoryQuantity(takenQuantity, unit, digits)} entnommen`,
    usedQuantity > 0 && `${formatInventoryQuantity(usedQuantity, unit, digits)} verbraucht`,
    returnedQuantity > 0 && `${formatInventoryQuantity(returnedQuantity, unit, digits)} zurück`,
    (usedQuantity > 0 || returnedQuantity > 0) &&
      openQuantity > 0 &&
      `${formatInventoryQuantity(openQuantity, unit, digits)} noch offen`,
  ].filter((fact) => typeof fact === 'string');
  return facts.join(' · ');
}

export function officeBookedQuantities(amounts: MaterialAmounts & { billableQuantity: number }) {
  const booked = bookedMaterialFacts(amounts, 3);
  const billable =
    amounts.billableQuantity > 0 &&
    'Abrechenbar ' + formatInventoryQuantity(amounts.billableQuantity, amounts.unit, 3);
  return [booked, billable].filter(Boolean).join(' · ');
}

export function materialQuantityPills(amounts: MaterialAmounts) {
  const { unit, plannedQuantity } = amounts;
  const facts = bookedMaterialFacts(amounts);
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {plannedQuantity > 0 && (
        <StatusPill domain="materialQuantity" state="planned" size="sm">
          <span className="tabular-nums">Bedarf {formatInventoryQuantity(plannedQuantity, unit)}</span>
        </StatusPill>
      )}
      {facts.length > 0 && (
        <StatusPill domain="materialQuantity" state="booked" size="sm" wrap>
          <span className="tabular-nums">{facts}</span>
        </StatusPill>
      )}
    </div>
  );
}
