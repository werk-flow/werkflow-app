import { lineAmountCents, type PriceQuantity } from '@/lib/inventory/line-amount';
import type { IdsNetPriceReading } from '@/lib/wholesaler-access/known-wholesalers';
import { type IdsDecimal, parseIdsDecimal, scaledIdsDecimal } from './ids-decimal';

// The shop's price of one basket line, shown beside the article's own purchase
// price and never applied to it (werk-flow/werkflow-planning#736, design
// section 4). take_over_ids_basket computes the same price for the order line;
// the cases in basket-price.test.ts hold for both.
//
// - How the net price reads is a fact of the wholesaler
//   (lib/wholesaler-access/known-wholesalers.ts): the line's total
//   (`line_total`, as the interface's own example shows) or the price of
//   PriceBasis units (`per_price_basis`).
// - The price quantity is PriceBasis when it is 1, 10, 100 or 1000, else 1.
// - The price per price quantity in cents is one exact quotient, rounded once,
//   half away from zero. A quantity counts in thousandths, as the order line
//   stores it.

export type ShopLinePrice = { cents: number; priceQuantity: PriceQuantity };

const ZERO = BigInt(0);
const ONE = BigInt(1);
const TWO = BigInt(2);
const TEN = BigInt(10);
const HUNDRED = BigInt(100);
const THOUSAND = BigInt(1000);
const PRICE_QUANTITIES: readonly PriceQuantity[] = [1, 10, 100, 1000];

/** An exact non-negative decimal as a fraction of integers. */
function fraction(decimal: IdsDecimal): { numerator: bigint; denominator: bigint } {
  return decimal.exponent >= 0
    ? { numerator: decimal.coefficient * TEN ** BigInt(decimal.exponent), denominator: ONE }
    : { numerator: decimal.coefficient, denominator: TEN ** BigInt(-decimal.exponent) };
}

function priceQuantityOf(basis: IdsDecimal | null): PriceQuantity {
  if (basis === null) return 1;
  const value = fraction(basis);
  if (value.denominator !== ONE) return 1;
  return PRICE_QUANTITIES.find((quantity) => BigInt(quantity) === value.numerator) ?? 1;
}

/** The shop's net price per price quantity, or null without a net price or with an unreadable value. */
export function shopLinePrice(
  line: { quantity: string; netPrice: string | null; priceBasis: string | null },
  reading: IdsNetPriceReading,
): ShopLinePrice | null {
  if (line.netPrice === null) return null;
  const net = parseIdsDecimal(line.netPrice);
  const quantity = parseIdsDecimal(line.quantity);
  const basis = line.priceBasis === null ? null : parseIdsDecimal(line.priceBasis);
  if (!net || net.negative || !quantity || (line.priceBasis !== null && !basis)) return null;
  const priceQuantity = priceQuantityOf(basis);
  const netFraction = fraction(net);
  // price = net × 100 × priceQuantity ÷ divisor, the divisor the quantity or the basis.
  let divisor: { numerator: bigint; denominator: bigint };
  if (reading === 'line_total') {
    const thousandths = scaledIdsDecimal(quantity, 3);
    if (thousandths <= ZERO) return null;
    divisor = { numerator: thousandths, denominator: THOUSAND };
  } else {
    divisor = basis ? fraction(basis) : { numerator: ONE, denominator: ONE };
    if (divisor.numerator <= ZERO) return null;
  }
  const numerator = netFraction.numerator * HUNDRED * BigInt(priceQuantity) * divisor.denominator;
  const denominator = netFraction.denominator * divisor.numerator;
  const cents = (numerator * TWO + denominator) / (denominator * TWO);
  if (cents > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return { cents: Number(cents), priceQuantity };
}

/**
 * The article's purchase price restated for the shop's price quantity, so the
 * two compare: `lineAmountCents(10, 400, 1)` is 4.000 cents for 10 m at 4,00 € a m.
 */
export function articlePriceForQuantity(
  article: { amountCents: number; priceQuantity: PriceQuantity },
  priceQuantity: PriceQuantity,
): number {
  return lineAmountCents(String(priceQuantity), article.amountCents, article.priceQuantity);
}

/**
 * The shop's price against the article's, in tenths of a percent, rounded once
 * half away from zero, from both exact prices per unit (never from the
 * article's restated, rounded cents); null when the article's is 0.
 */
export function priceDifferencePermille(
  shop: ShopLinePrice,
  article: { amountCents: number; priceQuantity: PriceQuantity },
): number | null {
  if (article.amountCents <= 0) return null;
  // shop.cents / shop.priceQuantity against article.amountCents / article.priceQuantity.
  const shopScaled = BigInt(shop.cents) * BigInt(article.priceQuantity);
  const base = BigInt(article.amountCents) * BigInt(shop.priceQuantity);
  const difference = (shopScaled - base) * THOUSAND;
  const magnitude = difference < ZERO ? -difference : difference;
  const rounded = (magnitude * TWO + base) / (base * TWO);
  return Number(difference < ZERO ? -rounded : rounded);
}
