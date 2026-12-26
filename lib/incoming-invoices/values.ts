import { isValidIsoDate } from '@/lib/calendar/date-range';
import { parseIdsDecimal, scaledIdsDecimal, type IdsDecimal } from '@/lib/ids/ids-decimal';

import { NotReadable, refuseInvoice } from './model';
import type { XmlElement } from './xml-tree';

// One stated value of an invoice, exact or refused. Nothing is rounded: an
// amount with half a cent has no place in the record, so the office types it.
// A refusal names the field, never the text.

const CURRENCY = 'EUR';
const MAX_TEXT_CHARS = 20_000;
/** What the database takes for a quantity and for a unit price in cents, in both directions. */
const MAX_QUANTITY = BigInt('1000000000000');
const MAX_PRICE_CENTS = BigInt(Number.MAX_SAFE_INTEGER);
const MAX_BASIS_POINTS = 10_000;
// The database counts some control characters as space too. One character is looked for: a pattern
// over the whole text overflows the stack on millions of blanks.
const NOT_BLANK = /[^\s\p{Cc}\u180e]/u;

export function unreadable(field: string): never {
  throw new NotReadable({ kind: 'format', code: 'value_unreadable', field });
}

/** The children a step names. One in a wrong namespace refuses the file: neither reading nor skipping it is right. */
function childrenOf(element: XmlElement, names: readonly string[]): XmlElement[] {
  const children = element.children.filter((child) => names.includes(child.name));
  return children.some((child) => child.isMisplaced) ? refuseInvoice('malformed') : children;
}

/** Every element at a path below `from`; a step may name alternatives, as `InvoiceLine|CreditNoteLine`. */
export function all(from: XmlElement, path: string): XmlElement[] {
  return path
    .split('/')
    .reduce<
      XmlElement[]
    >((found, step) => found.flatMap((element) => childrenOf(element, step.split('|'))), [from]);
}

/** The one element at a path. Two would leave open which one a person reads, so they are refused. */
export function one(from: XmlElement, path: string, field: string): XmlElement | null {
  const [element, second] = all(from, path);
  return second ? unreadable(field) : (element ?? null);
}

/** A stated text, or null for a blank one. */
export function statedText(value: string, field: string): string | null {
  if (!NOT_BLANK.test(value)) return null;
  const text = value.trim();
  return text.length > MAX_TEXT_CHARS ? unreadable(field) : text;
}

export function elementText(element: XmlElement | null, field: string): string | null {
  if (!element) return null;
  // A person may read a value whose digits lie partly in an element inside it.
  if (element.hasChildren) return unreadable(field);
  return statedText(element.text, field);
}

/** Whether an amount that WerkFlow does not keep says anything: neither blank nor zero, and never a refusal. */
export function isStatedAmount(element: XmlElement): boolean {
  if (element.hasChildren) return true;
  return NOT_BLANK.test(element.text) && parseIdsDecimal(element.text)?.coefficient !== BigInt(0);
}

function decimalOf(element: XmlElement | null, field: string): IdsDecimal | null {
  const text = elementText(element, field);
  return text === null ? null : (parseIdsDecimal(text) ?? unreadable(field));
}

/** The value in units of `10^-scale` when it is a whole number of them and safe to calculate with. */
function wholeUnits(element: XmlElement | null, scale: number, field: string): number | null {
  const decimal = decimalOf(element, field);
  if (!decimal) return null;
  const units = Number(scaledIdsDecimal(decimal, scale));
  return decimal.exponent < -scale || !Number.isSafeInteger(units) ? unreadable(field) : units;
}

export const isForeignAmount = (element: XmlElement): boolean =>
  element.attributes.currencyID !== undefined && element.attributes.currencyID.trim() !== CURRENCY;

/** An amount in cents, with the sign the document gives it. */
export function centsOf(element: XmlElement | null, field: string): number | null {
  if (element && isForeignAmount(element)) unreadable(field);
  return wholeUnits(element, 2, field);
}

/** A VAT percentage in basis points: `19.00` is 1900. */
export function basisPointsOf(element: XmlElement | null, field: string): number | null {
  const points = wholeUnits(element, 2, field);
  return points !== null && (points < 0 || points > MAX_BASIS_POINTS) ? unreadable(field) : points;
}

/** Whether `value × 10^shift` lies past the limit, to the last digit. */
function isPast(decimal: IdsDecimal, shift: number, limit: bigint): boolean {
  const places = Math.max(-(decimal.exponent + shift), 0);
  const magnitude = scaledIdsDecimal({ ...decimal, negative: false }, shift + places);
  return magnitude > limit * BigInt(10) ** BigInt(places);
}

/** `value × 10^shift` as plain decimal text. */
function plainDecimal({ negative, coefficient, exponent }: IdsDecimal, shift: number): string {
  const places = -(exponent + shift);
  const digits = coefficient.toString() + '0'.repeat(Math.max(-places, 0));
  const padded = digits.padStart(places + 1, '0');
  const text = places > 0 ? `${padded.slice(0, -places)}.${padded.slice(-places)}` : digits;
  return negative ? `-${text}` : text;
}

/** A quantity as decimal text; `positive` for the quantity a price counts for. */
export function quantityOf(element: XmlElement | null, field: string, positive = false): string | null {
  const decimal = decimalOf(element, field);
  if (!decimal) return null;
  if (
    isPast(decimal, 0, MAX_QUANTITY) ||
    (positive && (decimal.negative || decimal.coefficient === BigInt(0)))
  )
    unreadable(field);
  return plainDecimal(decimal, 0);
}

/** A unit price in cents as decimal text: it may carry fractions of a cent. */
export function priceCentsOf(element: XmlElement | null, field: string): string | null {
  if (element && isForeignAmount(element)) unreadable(field);
  const decimal = decimalOf(element, field);
  if (!decimal) return null;
  if (isPast(decimal, 2, MAX_PRICE_CENTS)) unreadable(field);
  return plainDecimal(decimal, 2);
}

/** A VAT category code such as `S` or `AE`. */
export function taxCategoryOf(element: XmlElement | null, field: string): string | null {
  const code = elementText(element, field);
  return code !== null && !/^[A-Z]{1,2}$/.test(code) ? unreadable(field) : code;
}

/** A calendar day: UN/CEFACT format 102 (`20260302`) or an XML date with an optional time zone. */
export function elementDay(element: XmlElement | null, field: string): string | null {
  const text = elementText(element, field);
  if (!element || text === null) return null;
  if (element.attributes.format !== undefined && element.attributes.format !== '102') unreadable(field);
  const match = /^(\d{4})(-?)(\d{2})\2(\d{2})(?:Z|[+-]\d{2}:\d{2})?$/.exec(text);
  const day = match ? `${match[1]}-${match[3]}-${match[4]}` : '';
  return isValidIsoDate(day) ? day : unreadable(field);
}
