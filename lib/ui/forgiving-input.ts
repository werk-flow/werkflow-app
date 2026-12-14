import { centsToEuroInput, parseEuroCents } from '@/lib/price-catalog/money';

/**
 * Forgiving input (werkflow-design skill, "Forms forgive"; werk-flow/werkflow-planning#923, N13):
 * a typed field accepts what people type, normalizes it when they leave the
 * field and names a problem only then. Each kind returns the text the field
 * shows afterwards, or `invalid` with the German sentence for `Field`.
 */
export type InputKind = 'phone' | 'iban' | 'postalCode' | 'amount';

export type NormalizedInput = { value: string; invalid?: string };

/** Spaces, dashes, slashes, dots and brackets between digits read as one space; „+49 (0)171“ drops its „(0)“. */
function normalizePhone(text: string): NormalizedInput {
  const value = text
    .replace(/\(0\)/g, ' ')
    .replace(/[^\d+]+/g, ' ')
    .trim()
    // Only a leading plus is the international prefix: „(+49)“ keeps it, a stray one inside goes.
    .replace(/(?!^)\+/g, '')
    .replace(/ {2,}/g, ' ')
    .trim();
  const digits = value.replace(/\D/g, '').length;
  if (value === '' || digits >= 5) return { value };
  return { value, invalid: 'Die Telefonnummer ist zu kurz. Prüf sie bitte noch mal.' };
}

/** ISO 13616 check: the country and check digits moved to the end, letters as numbers, mod 97 is 1. */
function ibanChecksumHolds(compact: string): boolean {
  const rearranged = compact.slice(4) + compact.slice(0, 4);
  let remainder = 0;
  for (const character of rearranged) {
    const digits = /\d/.test(character) ? character : String(character.charCodeAt(0) - 55);
    for (const digit of digits) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

/** Upper case in groups of four; a German IBAN has 22 characters. */
function normalizeIban(text: string): NormalizedInput {
  const compact = text.replace(/[\s.-]+/g, '').toUpperCase();
  const value = compact.replace(/(.{4})(?=.)/g, '$1 ');
  if (compact === '') return { value };
  const shapeHolds =
    /^[A-Z]{2}\d{2}[A-Z\d]{11,30}$/.test(compact) && (!compact.startsWith('DE') || compact.length === 22);
  if (shapeHolds && ibanChecksumHolds(compact)) return { value };
  return { value, invalid: 'Diese IBAN stimmt nicht. Prüf sie bitte noch mal.' };
}

/** Five digits; spaces and a leading „D-“ fall away. */
function normalizePostalCode(text: string): NormalizedInput {
  const value = text.replace(/^\s*D\s*-\s*/i, '').replace(/\s+/g, '');
  if (value === '' || /^\d{5}$/.test(value)) return { value };
  return { value, invalid: 'Eine Postleitzahl hat fünf Ziffern.' };
}

/** Comma or dot, spaces between thousands and a trailing „€“ are fine; the field then reads „1234,50“. */
function normalizeAmount(text: string): NormalizedInput {
  const compact = text.replace(/(\d)\s+(?=\d)/g, '$1');
  // The shape only: each form checks its own bound when it saves.
  const cents = parseEuroCents(compact, Number.MAX_SAFE_INTEGER);
  if (cents === undefined)
    return { value: text.trim(), invalid: 'Gib den Betrag als Zahl ein, etwa 1234,50.' };
  return { value: centsToEuroInput(cents) };
}

const NORMALIZERS: Record<InputKind, (text: string) => NormalizedInput> = {
  phone: normalizePhone,
  iban: normalizeIban,
  postalCode: normalizePostalCode,
  amount: normalizeAmount,
};

export function normalizeInput(kind: InputKind, text: string): NormalizedInput {
  return NORMALIZERS[kind](text);
}

/**
 * The keyboard each kind asks the browser for. Autofill stays off: most of
 * these fields hold a customer's data, where the browser would offer the
 * user's own; a field for the company's own data names its `autoComplete`.
 */
export const INPUT_KIND_ATTRIBUTES = {
  phone: { type: 'tel', inputMode: 'tel', autoComplete: 'off' },
  iban: { type: 'text', inputMode: 'text', autoComplete: 'off' },
  postalCode: { type: 'text', inputMode: 'numeric', autoComplete: 'off' },
  amount: { type: 'text', inputMode: 'decimal', autoComplete: 'off' },
} as const satisfies Record<InputKind, { type: string; inputMode: string; autoComplete: string }>;
