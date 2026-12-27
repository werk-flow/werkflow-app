// How a German decimal is typed and shown in a field, on the web and on the phone.

/**
 * Parse a comma- or dot-decimal string; returns 0 for unparseable input.
 * With a decimal comma, dots are thousands separators: „1.234,5“ is 1234.5,
 * not 0.
 */
export function parseDecimalInput(value: string): number {
  const trimmed = value.trim();
  const normalized = trimmed.includes(',') ? trimmed.replaceAll('.', '').replace(',', '.') : trimmed;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Format for display in a de-DE input: integers bare, decimals with comma. */
export function formatDecimalDe(value: number, maxFractionDigits = 2): string {
  return Number.isInteger(value)
    ? String(value)
    : value.toLocaleString('de-DE', {
        maximumFractionDigits: maxFractionDigits,
        useGrouping: false,
      });
}
