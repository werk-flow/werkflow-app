import { INVENTORY_UNITS } from '@/lib/inventory/units';
import { quantityInput } from './draft-form';
import type { InvoiceDetail } from './types';

/** „3,5 Std“ */
export function billedQuantity(line: Pick<InvoiceDetail['lines'][number], 'quantity' | 'unit'>): string {
  const unit = INVENTORY_UNITS.find((entry) => entry.code === line.unit)?.shortLabel ?? line.unit;
  return `${quantityInput(line.quantity)} ${unit}`;
}
