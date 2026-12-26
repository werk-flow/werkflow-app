import { INVENTORY_UNITS, type InventoryUnitDefinition } from '@werkflow/copy/inventory-units';

// The rules on the one list of units, which `@werkflow/copy/inventory-units` holds for the web and the phone.
export { INVENTORY_UNITS, type InventoryUnitDefinition };

export type InventoryUnitCode = (typeof INVENTORY_UNITS)[number]['code'];

/** The units a form offers: every unit that is not retired. */
export const OFFERED_INVENTORY_UNITS: readonly InventoryUnitDefinition[] = INVENTORY_UNITS.filter(
  (unit) => !unit.retired,
);

export function isInventoryUnitCode(value: string): value is InventoryUnitCode {
  return INVENTORY_UNITS.some((unit) => unit.code === value);
}

// Typed input after trimming, lower-casing, dropping a final dot and folding umlauts.
const UNIT_ALIASES: Record<string, InventoryUnitCode> = {
  stueck: 'piece',
  stuck: 'piece',
  stk: 'piece',
  st: 'piece',
  piece: 'piece',
  pieces: 'piece',
  meter: 'meter',
  m: 'meter',
  quadratmeter: 'square_meter',
  qm: 'square_meter',
  m2: 'square_meter',
  'm²': 'square_meter',
  square_meter: 'square_meter',
  kubikmeter: 'cubic_meter',
  cbm: 'cubic_meter',
  m3: 'cubic_meter',
  'm³': 'cubic_meter',
  cubic_meter: 'cubic_meter',
  kilometer: 'kilometer',
  km: 'kilometer',
  liter: 'liter',
  l: 'liter',
  kilogramm: 'kilogram',
  kilogram: 'kilogram',
  kg: 'kilogram',
  stunde: 'hour',
  stunden: 'hour',
  std: 'hour',
  h: 'hour',
  hour: 'hour',
  tag: 'day',
  tage: 'day',
  day: 'day',
  pauschal: 'flat_rate',
  pauschale: 'flat_rate',
  psch: 'flat_rate',
  flat_rate: 'flat_rate',
  rolle: 'roll',
  roll: 'roll',
  packung: 'package',
  paket: 'package',
  pkg: 'package',
  package: 'package',
  karton: 'box',
  ktn: 'box',
  box: 'box',
  set: 'set',
  satz: 'set',
  paar: 'pair',
  pair: 'pair',
  sack: 'sack',
  kartusche: 'cartridge',
  kart: 'cartridge',
  cartridge: 'cartridge',
  bund: 'bundle',
  bd: 'bundle',
  bundle: 'bundle',
  palette: 'pallet',
  pal: 'pallet',
  pallet: 'pallet',
  stange: 'rod',
  stangen: 'rod',
  stg: 'rod',
  rod: 'rod',
  ring: 'coil',
  ringe: 'coil',
  coil: 'coil',
};

/**
 * The unit code typed text names, or `null` when it names none. Empty text is
 * no unit either: a guessed Stück books the wrong quantity.
 */
export function normalizeInventoryUnitInput(value: string | null | undefined): InventoryUnitCode | null {
  const folded = (value ?? '')
    .trim()
    .toLowerCase()
    // An abbreviation keeps its meaning without its dot: „Stk.“, „Std.“, „Pkg.“.
    .replace(/\.$/, '')
    .replace(/ü/g, 'ue')
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe');
  return Object.hasOwn(UNIT_ALIASES, folded) ? (UNIT_ALIASES[folded] ?? null) : null;
}
