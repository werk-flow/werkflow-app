// German print formats for the renderer. Every value arrives as an integer or
// a decimal string, so no float ever rounds a printed amount.

const groupedInteger = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });

function grouped(digits: string): string {
  return groupedInteger.format(BigInt(digits));
}

/** The number alone, also used to prefill a payment field. */
export function formatGroupedEuroAmount(cents: number): string {
  if (!Number.isSafeInteger(cents)) throw new Error('document_amount_not_integer_cents');
  const absolute = Math.abs(cents);
  const euros = grouped(String(Math.trunc(absolute / 100)));
  const rest = String(absolute % 100).padStart(2, '0');
  return `${cents < 0 ? '-' : ''}${euros},${rest}`;
}

/** Keep the print renderer's plain-text spacing. */
export function formatEuroCents(cents: number): string {
  return `${formatGroupedEuroAmount(cents)} €`;
}

// In wrapping screen text the currency sign belongs on the same line as the number.
const EURO_SUFFIX = '\u00a0€';

export function formatScreenEuroCents(cents: number): string {
  return formatGroupedEuroAmount(cents) + EURO_SUFFIX;
}

/** `1286509` → `12.865 €`: a figure on a screen, rounded to the nearest euro and half away from zero. */
export function formatWholeEuros(cents: number): string {
  if (!Number.isSafeInteger(cents)) throw new Error('document_amount_not_integer_cents');
  const euros = Math.round(Math.abs(cents) / 100);
  return `${cents < 0 && euros > 0 ? '-' : ''}${grouped(String(euros))}${EURO_SUFFIX}`;
}

const QUANTITY = /^(-?)(\d+)(?:\.(\d{1,3}))?$/;

/** `1234.500` → `1.234,5`; at most three decimals, as a quantity is stored. */
export function formatQuantity(quantity: string): string {
  const match = QUANTITY.exec(quantity);
  if (!match) throw new Error('document_quantity_not_decimal');
  const [, sign = '', whole = '0', decimals = ''] = match;
  const fraction = decimals.replace(/0+$/, '');
  return `${sign}${grouped(whole)}${fraction ? `,${fraction}` : ''}`;
}

/** `1900` → `19 %`, `750` → `7,5 %`. */
export function formatTaxRate(basisPoints: number): string {
  if (!Number.isSafeInteger(basisPoints) || basisPoints < 0) throw new Error('document_tax_rate_invalid');
  const fraction = String(basisPoints % 100)
    .padStart(2, '0')
    .replace(/0+$/, '');
  return `${Math.trunc(basisPoints / 100)}${fraction ? `,${fraction}` : ''} %`;
}

/**
 * An Alternativposition's mark: the Position it stands for and what it costs
 * more or less, `Alternativposition zu 2.1, Minderpreis 370,00 €`.
 */
export function formatAlternativeMark(alternative: { number: string; differenceCents: number }): string {
  const { number, differenceCents } = alternative;
  const difference =
    differenceCents === 0
      ? 'gleicher Preis'
      : `${differenceCents > 0 ? 'Mehrpreis' : 'Minderpreis'} ${formatEuroCents(Math.abs(differenceCents))}`;
  return `Alternativposition zu ${number}, ${difference}`;
}

/**
 * A Nachlass's or Zuschlag's mark: the percentage and what it is of, and the
 * parts by VAT rate when it has several, each with its sign, as a credit at
 * one rate turns that rate's part of a Nachlass into a raise: `3 % auf Titel
 * 1, davon -127,50 € zu 19 % und -0,90 € zu 7 %`. Null for a fixed amount,
 * which its line says.
 */
export function formatAdjustmentMark(
  adjustment: { percentHundredths: number; of: string } | null,
  parts: ReadonlyArray<{ taxRateBasisPoints: number; amountCents: number }>,
): string | null {
  if (!adjustment) return null;
  // A rate in basis points is a percentage in hundredths, so both print alike.
  const head = `${formatTaxRate(adjustment.percentHundredths)} auf ${adjustment.of}`;
  if (parts.length < 2) return head;
  const split = parts.map(
    (part) => `${formatEuroCents(part.amountCents)} zu ${formatTaxRate(part.taxRateBasisPoints)}`,
  );
  return `${head}, davon ${split.slice(0, -1).join(', ')} und ${split.at(-1) ?? ''}`;
}
