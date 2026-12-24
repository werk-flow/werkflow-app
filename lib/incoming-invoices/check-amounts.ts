import type { AmountCode, SupplierInvoiceValues } from './model';

// Whether an invoice's stated amounts add up, to the cent. Nothing is
// recomputed or corrected and no tax is derived from a rate: the values stay as
// stated and the office decides. The database asks for the first four again
// before an approval (guard_supplier_invoice).

/** Stated amounts that only this check needs; an absent allowance or charge total means none. */
export type StatedSums = {
  lineTotalCents: number | null;
  allowanceTotalCents: number;
  chargeTotalCents: number;
  allowancesCents: readonly number[];
  chargesCents: readonly number[];
  /** The net of each line that counts towards the total; null for one that states none. */
  countedLinesCents: ReadonlyArray<number | null>;
};

/** Null when a part is not stated; exact beyond the safe integers a hostile file could add up to. */
const centsSum = (parts: ReadonlyArray<number | null>): bigint | null =>
  parts.reduce<bigint | null>(
    (total, part) => (total === null || part === null ? null : total + BigInt(part)),
    BigInt(0),
  );

/** Whether a stated total differs from its parts; a missing one of them proves nothing. */
function isOff(total: number | null, parts: ReadonlyArray<number | null>): boolean {
  const sum = centsSum(parts);
  return total !== null && sum !== null && sum !== BigInt(total);
}

export function checkAmounts(values: SupplierInvoiceValues, stated: StatedSums): AmountCode[] {
  const { net_cents: net, tax_cents: tax, gross_cents: gross, taxes } = values;
  const { lineTotalCents: lineTotal, countedLinesCents: lines } = stated;
  const { allowanceTotalCents: allowance, chargeTotalCents: charge } = stated;
  const checks: ReadonlyArray<readonly [AmountCode, boolean]> = [
    ['total_missing', [net, tax, gross, lineTotal].includes(null)],
    ['gross_total', isOff(gross, [net, tax])],
    [
      'net_by_tax_rate',
      isOff(
        net,
        taxes.map((row) => row.net_cents),
      ),
    ],
    [
      'tax_by_tax_rate',
      isOff(
        tax,
        taxes.map((row) => row.tax_cents),
      ),
    ],
    // A line without its net leaves the total of the lines open, which is a finding too.
    ['line_total', isOff(lineTotal, lines) || (lineTotal !== null && lines.includes(null))],
    ['allowance_total', isOff(allowance, stated.allowancesCents)],
    ['charge_total', isOff(charge, stated.chargesCents)],
    ['net_total', isOff(net, [lineTotal, -allowance, charge])],
  ];
  return checks.flatMap(([code, isFound]) => (isFound ? [code] : []));
}
