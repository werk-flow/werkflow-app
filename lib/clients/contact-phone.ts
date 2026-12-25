/** The „(0)“ people write after a country code: it is dialed only without the code. */
const TRUNK_ZERO = /^(\D*(?:\+|00)\s*\d{1,3}\D*)\(0\)/;

/** A slash or a spaced dash directly after the area code: „0221 / 4710100“ is one number. */
const AFTER_AREA_CODE = /^(\D*(?:(?:\+|00)\s*\d{1,3}[\s().]*\d{1,4}|0\d{1,4})\)?)\s*(?:\/|\s\p{Pd}\s)/u;

// What stands between two numbers in one field: any other sign a number is not written with, a line, a spaced
// dash, or anything before a new prefix. „0221 4710-0“ is one number.
const NUMBER_SEPARATOR = /[^\d\s()+.\p{Pd}]+|\n+|\s\p{Pd}|\p{Pd}\s|[\s().\p{Pd}]+(?=\+|0(?:[2-9]|1[5-7])\d)/u;

// Digits that may belong to a note after the number: in brackets, or a short group before a word.
// „0171 3920031 (mobil)“ and „0221 4710-0 Zentrale“ are one number, „030 1234567 (9-17 Uhr)“ and „24h“ are in doubt.
const NOTE_DIGITS = /\d(?:\D*\d){5,}\D*\(\D*\d|[\s(]\d{1,2}(?!\d)[^\s\p{L}]*\s*\p{L}|\d\p{L}/u;

/** At most 15 digits, and no zero after the code of a country whose numbers drop it. */
const ONE_NUMBER = /^(?!(?:\+|00)4[139]0)\+?\d{1,15}$/;

/** The `tel:` href of a stored phone number, or null when the text does not read as exactly one number. */
export function contactTelHref(phone: string): string | null {
  const joined = phone.replace(TRUNK_ZERO, '$1').replace(AFTER_AREA_CODE, '$1 ');
  if (NOTE_DIGITS.test(joined)) return null;
  const [text = '', ...others] = joined.split(NUMBER_SEPARATOR).filter((part) => /\d/.test(part));
  // tel: links work most reliably with digits and a leading + only.
  const number = text.replace(/[^\d+]/g, '');
  return others.length === 0 && ONE_NUMBER.test(number) ? `tel:${number}` : null;
}
