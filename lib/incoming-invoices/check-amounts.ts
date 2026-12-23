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

// Exact beyond the safe integers a hostile file could add up to.
const centsSum = (cents: readonly number[]): bigint =>
  cents.reduce((total, value) => total + BigInt(value), BigInt(0));

export function checkAmounts(values: SupplierInvoiceValues, stated: StatedSums): AmountCode[] {
  const { net_cents: net, tax_cents: tax, gross_cents: gross, taxes } = values;
  const { lineTotalCents: lineTotal, countedLinesCents: lines } = stated;
  if (net === null || tax === null || gross === null || lineTotal === null) return ['total_missing'];
  const stateNet = lines.filter((cents) => cents !== null);
  const checks: Record<Exclude<AmountCode, 'total_missing'>, boolean> = {
    gross_total: centsSum([net, tax]) === centsSum([gross]),
    net_by_tax_rate: centsSum(taxes.map((row) => row.net_cents)) === centsSum([net]),
    tax_by_tax_rate: centsSum(taxes.map((row) => row.tax_cents)) === centsSum([tax]),
    line_total: stateNet.length === lines.length && centsSum(stateNet) === centsSum([lineTotal]),
    allowance_total: centsSum(stated.allowancesCents) === centsSum([stated.allowanceTotalCents]),
    charge_total: centsSum(stated.chargesCents) === centsSum([stated.chargeTotalCents]),
    net_total:
      centsSum([lineTotal, -stated.allowanceTotalCents, stated.chargeTotalCents]) === centsSum([net]),
  };
  const codes: ReadonlyArray<keyof typeof checks> = [
    'gross_total',
    'net_by_tax_rate',
    'tax_by_tax_rate',
    'line_total',
    'allowance_total',
    'charge_total',
    'net_total',
  ];
  return codes.filter((code) => !checks[code]);
}
