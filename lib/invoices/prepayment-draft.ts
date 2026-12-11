import { formatTaxRate } from '@/lib/document-rendering/format';
import type { WorkOrder } from '@/lib/orders/types';
import { MAX_LINE_NET_CENTS } from './amounts';
import {
  INVOICE_TAX_RATES,
  MAX_INVOICE_UNIT_PRICE_CENTS,
  type InvoiceLineValues,
  type InvoiceTaxRate,
} from './types';

const BASIS_POINTS = BigInt(10_000);

type DepositOrder = Pick<WorkOrder, 'scope' | 'offerNumber'> & {
  changes: ReadonlyArray<Pick<WorkOrder['changes'][number], 'decision' | 'scope'>>;
};

function workNetByRate(orders: readonly DepositOrder[]): Map<InvoiceTaxRate, bigint> {
  const net = new Map<InvoiceTaxRate, bigint>();
  const scopes = orders.flatMap(({ scope, changes }) => [
    scope,
    ...changes.filter(({ decision }) => decision === 'released').map((change) => change.scope),
  ]);
  for (const section of scopes.flat()) {
    for (const position of section.positions) {
      const parts =
        position.kind === 'adjustment' ? position.taxSplit : position.kind === 'free' ? [position] : [];
      for (const { taxRateBasisPoints: rate, amountCents } of parts) {
        net.set(rate, (net.get(rate) ?? BigInt(0)) + BigInt(amountCents));
      }
    }
  }
  return net;
}

function depositName(orders: readonly DepositOrder[], share: number): string {
  const label = `Anzahlung ${formatTaxRate(share)}`;
  const offers = [...new Set(orders.map((order) => order.offerNumber))];
  const reference = offers.length === 1 ? 'Angebot' : 'den Angeboten';
  const fullName = `${label} gemäß ${reference} ${offers.join(', ')}`;
  return fullName.length <= 200 ? fullName : `${label} gemäß ${reference}`;
}

function depositLinesAtRate(name: string, cents: bigint, rate: InvoiceTaxRate): InvoiceLineValues[] {
  const lines: InvoiceLineValues[] = [];
  const sign = cents < 0 ? -1 : 1;
  let remaining = cents * BigInt(sign);
  const maxPrice = BigInt(MAX_INVOICE_UNIT_PRICE_CENTS);
  // Large deposits still use editable lines. Use a whole quantity at the maximum
  // unit price, then a line for any remainder that cannot fit in that quantity.
  while (remaining > 0 && lines.length <= 500) {
    const whole =
      (remaining < BigInt(MAX_LINE_NET_CENTS) ? remaining : BigInt(MAX_LINE_NET_CENTS)) / maxPrice;
    const price = whole > 0 ? maxPrice : remaining;
    const quantity = whole > 0 ? whole : BigInt(1);
    lines.push({
      name,
      description: '',
      quantity: String(quantity * BigInt(sign)),
      unit: 'flat_rate',
      unitPriceCents: Number(price),
      priceQuantity: 1,
      taxRateBasisPoints: rate,
    });
    remaining -= quantity * price;
  }
  return lines;
}

/**
 * An accepted share of the work's frozen net per VAT rate, including released
 * priced changes. Round each rate up to the cent so the exact Schlussrechnung
 * threshold is reached. The office can edit these lines like any others.
 * Empty for work without a positive net. Null when the draft would exceed its line limit.
 */
export function prepaymentDraftLines(
  orders: readonly DepositOrder[],
  share: number,
): InvoiceLineValues[] | null {
  const net = workNetByRate(orders);
  if ([...net.values()].reduce((sum, cents) => sum + cents, BigInt(0)) <= 0) return [];
  const name = depositName(orders, share);
  const lines = INVOICE_TAX_RATES.flatMap((rate) => {
    const product = (net.get(rate) ?? BigInt(0)) * BigInt(share);
    // BigInt division truncates toward zero, which already rounds a negative share up.
    const cents = (product > 0 ? product + BASIS_POINTS - BigInt(1) : product) / BASIS_POINTS;
    return depositLinesAtRate(name, cents, rate);
  });
  return lines.length <= 500 ? lines : null;
}
