import type { ActionResult } from '@/lib/action-result';
import { type InventoryUnitCode, INVENTORY_UNITS } from './units';

// The UN/ECE unit codes wholesalers send, in Open Masterdata prices, IDS
// Connect baskets and e-invoices: the one owner of their mapping. Only exact matches
// map: a dozen is not a piece, and grams are not kilograms. A code that maps
// to no inventory unit keeps its German label as a line's unit text, never
// Stück.

const MAPPED: Readonly<Record<string, InventoryUnitCode>> = {
  PCE: 'piece',
  // An e-invoice's piece: H87 is „piece“, C62 is „one“.
  H87: 'piece',
  C62: 'piece',
  MTR: 'meter',
  KGM: 'kilogram',
  LTR: 'liter',
  MTK: 'square_meter',
  MTQ: 'cubic_meter',
  KTM: 'kilometer',
  PR: 'pair',
  SET: 'set',
};

/** Codes with a stored German label but no inventory unit. */
const UNMAPPED_LABELS: Readonly<Record<string, string>> = {
  DZN: 'Dutzend',
  GRM: 'Gramm',
  HLT: 'Hektoliter',
  TNE: 'Tonne',
  MMT: 'Millimeter',
  CMT: 'Zentimeter',
  CMK: 'Quadratzentimeter',
  CMQ: 'Kubikzentimeter',
};

// SQL also matches by label. Adding these display names to the RPC table would change which units count as equal.
const DISPLAY_LABELS: Readonly<Record<string, string>> = {
  ...UNMAPPED_LABELS,
  HUR: 'Std.',
  MIN: 'Min.',
  DAY: 'Tag',
  WEE: 'Woche',
  MON: 'Monat',
  ANN: 'Jahr',
  LS: 'Pauschale',
  KMT: 'km',
  MLT: 'ml',
  KWH: 'kWh',
  XRO: 'Rolle',
  XPK: 'Packung',
  XCT: 'Karton',
  XSA: 'Sack',
  XCQ: 'Kartusche',
  XBE: 'Bund',
  XPX: 'Palette',
  XRD: 'Stange',
  XRG: 'Ring',
};

/** A code's inventory unit, or a refusal. No guessed unit or pack conversion. */
export function mapTradeUnitCode(code: string): ActionResult<{ unit: InventoryUnitCode }, 'unknown_unit'> {
  const unit = Object.hasOwn(MAPPED, code) ? MAPPED[code] : undefined;
  return unit ? { success: true, unit } : { success: false, error: 'unknown_unit' };
}

/** What a line in this code counts in: its inventory unit or none, and its German unit text. */
export function tradeUnitOf(code: string): { unit: InventoryUnitCode | null; label: string } {
  const mapped = mapTradeUnitCode(code);
  if (mapped.success) {
    const definition = INVENTORY_UNITS.find((unit) => unit.code === mapped.unit);
    return { unit: mapped.unit, label: definition?.label ?? mapped.unit };
  }
  const label = Object.hasOwn(DISPLAY_LABELS, code) ? DISPLAY_LABELS[code] : undefined;
  return { unit: null, label: label ?? code };
}

/**
 * The unit and label mappings that basket takeover and invoice comparison
 * read. The server passes this table, so the database keeps no copy.
 */
export function tradeUnitCodeTable(): Record<string, { unit: InventoryUnitCode | null; label: string }> {
  return Object.fromEntries(
    [...Object.keys(MAPPED), ...Object.keys(UNMAPPED_LABELS)].map((code) => [code, tradeUnitOf(code)]),
  );
}
