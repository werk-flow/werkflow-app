/**
 * Forgiving input (werkflow-design skill, "Forms forgive"; werk-flow/werkflow-planning#923, N13):
 * a typed field accepts what people type, normalizes it when they leave the
 * field and names a problem only then. A kind's `normalize` returns the text
 * the field shows afterwards, or `invalid` with the German sentence for `Field`.
 *
 * A kind is a value its fields import, never a name `Input` looks up: `Input`
 * sits on every page, and only the pages with a typed field carry its code
 * (`lab.admin.settings-open`, `lab.field.job-open`). The amount kind lives in
 * amount-input.ts, so its money parser travels only with amount fields.
 */
export type NormalizedInput = { value: string; invalid?: string };

export type InputKind = {
  /**
   * The keyboard the kind asks the browser for. Autofill stays off: most of
   * these fields hold a customer's data, where the browser would offer the
   * user's own; a field for the company's own data names its `autoComplete`.
   */
  attributes: {
    type: 'tel' | 'text';
    inputMode: 'tel' | 'text' | 'numeric' | 'decimal';
    autoComplete: 'off';
    autoCapitalize?: 'characters';
    spellCheck?: false;
  };
  normalize: (text: string) => NormalizedInput;
};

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

/** Spaces, dashes, slashes, dots and brackets between digits read as one space. */
export const PHONE_KIND: InputKind = {
  attributes: { type: 'tel', inputMode: 'tel', autoComplete: 'off' },
  normalize: normalizePhone,
};

/** Upper case in groups of four, with its check digits verified. */
export const IBAN_KIND: InputKind = {
  attributes: {
    type: 'text',
    inputMode: 'text',
    autoComplete: 'off',
    autoCapitalize: 'characters',
    spellCheck: false,
  },
  normalize: normalizeIban,
};

/** Five digits. */
export const POSTAL_CODE_KIND: InputKind = {
  attributes: { type: 'text', inputMode: 'numeric', autoComplete: 'off' },
  normalize: normalizePostalCode,
};
