// What separates two numbers in one field: a word, a comma or a line, and a slash or a spaced dash
// before a new prefix. „0221/4710100“ and „0221 4710-0“ are one number.
const NUMBER_SEPARATOR = /[\p{L},;|\n]+|(?:\/|\s[-–])(?=[\s(]*(?:\+|0\d))/u;

/** The „(0)“ people write after a country code: it is dialed only without the code. */
const TRUNK_ZERO = /^([^\d+]*(?:\+|00)[\d\s)]*)\(0\)/;

/** The `tel:` href of a stored phone number, or null when the text does not read as exactly one number. */
export function contactTelHref(phone: string): string | null {
  const [text = '', ...others] = phone.split(NUMBER_SEPARATOR).filter((part) => /\d/.test(part));
  // tel: links work most reliably with digits and a leading + only. A number has at most 15 digits.
  const number = text.replace(TRUNK_ZERO, '$1').replace(/[^\d+]/g, '');
  return others.length === 0 && /^\+?\d{1,15}$/.test(number) ? `tel:${number}` : null;
}
