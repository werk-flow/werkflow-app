/**
 * Shared de-DE decimal input handling for numeric controls
 * (QuantityStepper, DurationHoursInput). Users type comma decimals;
 * the app stores dot decimals.
 */

// The phone reads and writes a quantity by the same two rules.
export { formatDecimalDe, parseDecimalInput } from '@werkflow/domain/decimal';

/** Keep only digits and a single decimal separator, normalizing ',' to '.'. */
export function sanitizeDecimalInput(value: string): string {
  const normalized = value.replace(',', '.');
  let result = '';
  let hasDot = false;

  for (const char of normalized) {
    if (char >= '0' && char <= '9') {
      result += char;
      continue;
    }

    if (char === '.' && !hasDot) {
      result += char;
      hasDot = true;
    }
  }

  return result;
}

/**
 * Parse an optional non-negative decimal typed with a comma or a dot, for a
 * column that stores `maxFractionDigits` fractional digits. Empty input is
 * `null`; anything else that is not such a number, including more fractional
 * digits than the column holds, is `undefined` so the field can refuse it
 * instead of the database rounding it silently.
 */
export function parseBoundedDecimalInput(
  value: string,
  maxFractionDigits: number,
): number | null | undefined {
  const trimmed = value.trim().replace(',', '.');
  if (trimmed.length === 0) return null;
  const match = /^(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) return undefined;
  const fraction = match[2] ?? '';
  return fraction.length <= maxFractionDigits ? Number(trimmed) : undefined;
}

/** A whole number typed without sign or separator, at most nine digits, from `minimum` to `maximum`; null otherwise. */
export function parseWholeNumberInput(value: string, minimum: number, maximum: number): number | null {
  const trimmed = value.trim();
  if (!/^\d{1,9}$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return parsed >= minimum && parsed <= maximum ? parsed : null;
}
