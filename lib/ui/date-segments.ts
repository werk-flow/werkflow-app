/** How far ahead of the current year two digits still mean this century. */
const TWO_DIGIT_YEARS_AHEAD = 20;

/**
 * The year typed digits mean, or no year for three or four zeros. One or two digits are short for the
 * year a person expects: in 2026, `26` is 2026, `46` is 2046 and `47` is 1947. Three and four digits
 * are taken as typed.
 */
export function yearFromTypedDigits(digits: string, currentYear: number): number | undefined {
  const typed = Number(digits);
  if (digits.length > 2) return typed > 0 ? typed : undefined;
  if (!digits) return undefined;
  return 2000 + typed <= currentYear + TWO_DIGIT_YEARS_AHEAD ? 2000 + typed : 1900 + typed;
}

/** Why a date is not saved: no saved date lies before 1900, so an earlier year is a typing mistake, such as `202`. */
export function earlyDateError(date: Date | undefined): string | null {
  return date && date.getFullYear() < 1900 ? 'Bitte wähle ein gültiges Datum.' : null;
}

/**
 * Builds a local-midnight date from typed day/month/year segments. The day is
 * clamped to the month's last day; any segment below 1 yields no date.
 * `setFullYear` keeps years below 100 literal instead of mapping them to 19xx.
 */
export function buildDateFromSegments(day: number, month: number, year: number): Date | undefined {
  if (day < 1 || month < 1 || year < 1) return undefined;
  const endOfMonth = new Date(0);
  endOfMonth.setFullYear(year, month, 0);
  const maxDay = endOfMonth.getDate();
  const clampedDay = Math.min(day, maxDay);
  const result = new Date(0);
  result.setFullYear(year, month - 1, clampedDay);
  result.setHours(0, 0, 0, 0);
  return result;
}
