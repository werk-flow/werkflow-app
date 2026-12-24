// The one list of units. An article's unit is its base unit: stock, job
// material, prices and offers count in it. The database refuses an article
// unit outside this list; the list in its newest migration equals this one
// (units.test.ts), so a new unit comes with a migration that replaces it.
//
// A code is stable: offer and order lines keep code and label as a snapshot.
// A unit that is no longer wanted is retired (kept here, no longer offered in
// forms), never renamed or deleted.

export type InventoryUnitDefinition = {
  code: string;
  /** The long German label, for forms and lists. */
  label: string;
  /** The short German label, for documents and narrow cells. */
  shortLabel: string;
  /** A retired unit stays valid on existing rows and is no longer offered. */
  retired: boolean;
};

export const INVENTORY_UNITS = [
  { code: 'piece', label: 'Stück', shortLabel: 'Stk', retired: false },
  { code: 'meter', label: 'Meter', shortLabel: 'm', retired: false },
  { code: 'square_meter', label: 'Quadratmeter', shortLabel: 'm²', retired: false },
  { code: 'cubic_meter', label: 'Kubikmeter', shortLabel: 'm³', retired: false },
  { code: 'kilometer', label: 'Kilometer', shortLabel: 'km', retired: false },
  { code: 'liter', label: 'Liter', shortLabel: 'l', retired: false },
  { code: 'kilogram', label: 'Kilogramm', shortLabel: 'kg', retired: false },
  { code: 'hour', label: 'Stunde', shortLabel: 'Std', retired: false },
  { code: 'day', label: 'Tag', shortLabel: 'Tag', retired: false },
  { code: 'flat_rate', label: 'Pauschal', shortLabel: 'psch', retired: false },
  { code: 'roll', label: 'Rolle', shortLabel: 'Rolle', retired: false },
  { code: 'package', label: 'Packung', shortLabel: 'Pkg', retired: false },
  { code: 'box', label: 'Karton', shortLabel: 'Ktn', retired: false },
  { code: 'set', label: 'Set', shortLabel: 'Satz', retired: false },
  { code: 'pair', label: 'Paar', shortLabel: 'Paar', retired: false },
  { code: 'sack', label: 'Sack', shortLabel: 'Sack', retired: false },
  { code: 'cartridge', label: 'Kartusche', shortLabel: 'Kart', retired: false },
  { code: 'bundle', label: 'Bund', shortLabel: 'Bd', retired: false },
  { code: 'pallet', label: 'Palette', shortLabel: 'Pal', retired: false },
  { code: 'rod', label: 'Stange', shortLabel: 'Stg', retired: false },
  { code: 'coil', label: 'Ring', shortLabel: 'Ring', retired: false },
] as const satisfies readonly InventoryUnitDefinition[];

export function formatInventoryQuantity(quantity: number, unit: string, maximumFractionDigits = 2): string {
  const formatter = new Intl.NumberFormat('de-DE', {
    maximumFractionDigits,
  });
  return `${formatter.format(quantity)} ${getInventoryUnitLabel(unit)}`;
}

/** The long label of a unit, or the stored text itself for a unit outside the list. */
export function getInventoryUnitLabel(unit: string): string {
  return INVENTORY_UNITS.find((entry) => entry.code === unit)?.label ?? unit;
}
