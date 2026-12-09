import type { ActionResult } from '@/lib/action-result';
import type { InventoryUnitCode } from '../units';

// Only exact unit matches: a dozen is not a piece, and grams are not kilograms.
const OMD_UNITS: Readonly<Record<string, InventoryUnitCode>> = {
  PCE: 'piece',
  MTR: 'meter',
  KGM: 'kilogram',
  LTR: 'liter',
  MTK: 'square_meter',
  MTQ: 'cubic_meter',
  KTM: 'kilometer',
  PR: 'pair',
  SET: 'set',
};

/** An OMD code's inventory unit, or a refusal. No guessed unit or pack conversion. */
export function mapOmdUnit(code: string): ActionResult<{ unit: InventoryUnitCode }, 'unknown_unit'> {
  const unit = Object.hasOwn(OMD_UNITS, code) ? OMD_UNITS[code] : undefined;
  return unit ? { success: true, unit } : { success: false, error: 'unknown_unit' };
}
