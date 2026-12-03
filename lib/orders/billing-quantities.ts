import { PRICE_QUANTITIES } from '@/lib/inventory/article-price-terms';
import { lineAmountCents, type PriceQuantity } from '@/lib/inventory/line-amount';

// The quantities of a billing review in integer thousandths, as numeric(12,3)
// stores them: what a source holds, what earlier steps handed on, and what
// remains (supabase/migrations/20271001090000_review_billable_work_per_billing_step.sql
// enforces the same bound). A quantity may be negative: a credit line of the
// Auftragsumfang, or a correction that hands back.

/** A stored quantity („12.500“, „-1“) or a reader's number (12.5) in thousandths. */
export function thousandthsOf(quantity: string | number): number {
  const value = Math.round(Number(quantity) * 1000);
  if (!Number.isSafeInteger(value)) throw new RangeError('A quantity has at most three decimals.');
  return value;
}

/** The decimal text the database takes: 12500 → „12.5“, -1 → „-0.001“. */
export function quantityText(thousandths: number): string {
  const sign = thousandths < 0 ? '-' : '';
  const magnitude = Math.abs(thousandths);
  const fraction = String(magnitude % 1000)
    .padStart(3, '0')
    .replace(/0+$/, '');
  return `${sign}${String(Math.trunc(magnitude / 1000))}${fraction ? `.${fraction}` : ''}`;
}

/** A typed quantity with a comma or a dot, signed, at most three decimals, in thousandths; null otherwise. */
export function parseQuantityInput(text: string): number | null {
  const match = /^(-?)(\d{1,9})(?:[.,](\d{1,3}))?$/.exec(text.trim());
  if (!match) return null;
  const [, sign = '', whole = '0', fraction = ''] = match;
  const magnitude = Number(whole) * 1000 + Number(fraction.padEnd(3, '0'));
  return sign === '-' ? -magnitude : magnitude;
}

/** The used quantity of a material line: its use events with their corrections, which are negative. */
export function usedThousandths(events: readonly { quantity: number }[]): number {
  return events.reduce((sum, event) => sum + thousandthsOf(event.quantity), 0);
}

/** What earlier steps handed on of one source, billable and excluded apart. */
export type HandedOn = { billable: number; excluded: number };

/** What remains of a source: ordered or used, minus everything earlier steps handed on. */
export function remainingThousandths(available: number, handedOn: HandedOn): number {
  return available - handedOn.billable - handedOn.excluded;
}

/**
 * What a new step may hand on of a source: what remains, in the sign of what
 * the source holds. 0 also when earlier steps handed on more than a lowered use
 * left; only a correction of such a step hands it back.
 */
export function openThousandths(available: number, handedOn: HandedOn): number {
  const remaining = remainingThousandths(available, handedOn);
  return Math.sign(remaining) === Math.sign(available) ? remaining : 0;
}

/** Whether a step may hand on `quantity` of what remains: in its sign and no more of it. */
export function fitsRemaining(quantity: number, remaining: number): boolean {
  return (
    quantity !== 0 &&
    Math.sign(quantity) === Math.sign(remaining) &&
    Math.abs(quantity) <= Math.abs(remaining)
  );
}

/** A material line's cost basis: its newest use's snapshot per price quantity; null when that use has none. */
export function newestCostBasis(
  events: readonly { quantity: number; cost: { amountCents: number; priceQuantity: number } | null }[],
): CostBasis | null {
  // The newest use decides, also when no purchase price applied to it; a correction never does.
  const cost = events.findLast((event) => event.quantity > 0)?.cost;
  if (!cost || !isPriceQuantity(cost.priceQuantity)) return null;
  return { amountCents: cost.amountCents, priceQuantity: cost.priceQuantity };
}

/** A cost per price quantity, as a material use keeps it and a billing step freezes it. */
export type CostBasis = { amountCents: number; priceQuantity: PriceQuantity };

/** A saved position as its cost is read: what it hands on or back, and its frozen cost basis. */
type CostedPosition = {
  id: string;
  sourceKind: string;
  sourceId: string;
  decision: string;
  /** The stored decimal, „2.500“. */
  quantity: string;
  costBasis: CostBasis | null;
};

/**
 * Each saved position's cost, by position id: its quantity at its frozen cost
 * basis by E1's one line rule; null without a basis. A correction's cost is
 * what the corrected step's position then holds, valued once, less what it held
 * before, as its amount is: a return of everything in parts leaves 0. `steps`
 * come in their order, a correction after the step it names.
 */
export function positionCostsCents(
  steps: readonly { id: string; correctsStepId: string | null; positions: readonly CostedPosition[] }[],
): Map<string, number | null> {
  const held = new Map<string, number>();
  const costs = new Map<string, number | null>();
  for (const step of steps) {
    for (const position of step.positions) {
      const key = [
        step.correctsStepId ?? step.id,
        position.sourceKind,
        position.sourceId,
        position.decision,
      ].join(':');
      const thousandths = thousandthsOf(position.quantity);
      // An original position is valued alone, once; a correction against what its position held.
      const before = step.correctsStepId ? (held.get(key) ?? 0) : 0;
      held.set(key, (held.get(key) ?? 0) + thousandths);
      const basis = position.costBasis;
      costs.set(
        position.id,
        basis && positionAmountCents(before + thousandths, basis) - positionAmountCents(before, basis),
      );
    }
  }
  return costs;
}

/** A position's amount of `thousandths` at a price, by E1's one line rule. */
export function positionAmountCents(
  thousandths: number,
  price: { amountCents: number; priceQuantity: PriceQuantity },
): number {
  return lineAmountCents({ thousandths: BigInt(thousandths) }, price.amountCents, price.priceQuantity);
}

function isPriceQuantity(value: number): value is PriceQuantity {
  return PRICE_QUANTITIES.some((priceQuantity) => priceQuantity === value);
}
