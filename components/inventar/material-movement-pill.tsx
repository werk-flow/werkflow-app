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

function bookedMaterialFacts({ unit, takenQuantity, usedQuantity, returnedQuantity }: MaterialAmounts) {
  const openQuantity = openMaterialQuantity({ takenQuantity, usedQuantity, returnedQuantity });
  const facts = [
    takenQuantity > 0 && `${formatInventoryQuantity(takenQuantity, unit, 3)} entnommen`,
    usedQuantity > 0 && `${formatInventoryQuantity(usedQuantity, unit, 3)} verbraucht`,
    returnedQuantity > 0 && `${formatInventoryQuantity(returnedQuantity, unit, 3)} zurück`,
    (usedQuantity > 0 || returnedQuantity > 0) &&
      openQuantity > 0 &&
      `${formatInventoryQuantity(openQuantity, unit, 3)} noch offen`,
  ].filter((fact) => typeof fact === 'string');
  return facts.join(' · ');
}

export function officeQuantityFacts(amounts: MaterialAmounts & { billableQuantity: number }) {
  const booked = bookedMaterialFacts(amounts);
  const billable =
    amounts.billableQuantity > 0 &&
    'Abrechenbar ' + formatInventoryQuantity(amounts.billableQuantity, amounts.unit, 3);
  return { booked, billable };
}

export function officeBookedQuantities(amounts: MaterialAmounts & { billableQuantity: number }) {
  const { booked, billable } = officeQuantityFacts(amounts);
  return [booked, billable].filter(Boolean).join(' · ');
}

export function materialQuantityPills(amounts: MaterialAmounts) {
  const { unit, plannedQuantity } = amounts;
  const facts = bookedMaterialFacts(amounts);
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {plannedQuantity > 0 && (
        <StatusPill domain="materialQuantity" state="planned" size="sm">
          <span className="tabular-nums">Bedarf {formatInventoryQuantity(plannedQuantity, unit, 3)}</span>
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
