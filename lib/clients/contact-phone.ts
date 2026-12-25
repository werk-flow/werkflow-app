// What stands between two numbers in one field: any sign a number is not written with, a slash or a spaced
// dash before a zero or a plus, or anything before a new prefix. „0221/4710100“ and „0221 4710-0“ are one number.
const NUMBER_SEPARATOR =
  /[^\d\s()+./\p{Pd}]+|\n+|(?:\/|\s\p{Pd})(?=[\s(]*(?:\+|0\d))|[\s()./\p{Pd}]+(?=\+|0(?:[2-9]|1[5-7])\d)/u;

/** The „(0)“ people write after a country code: it is dialed only without the code. */
const TRUNK_ZERO = /^(\D*(?:\+|00)\s*\d{1,3}\D*)\(0\)/;

/** At most 15 digits, and no zero after the code of a country whose numbers drop it. */
const ONE_NUMBER = /^(?!(?:\+|00)4[139]0)\+?\d{1,15}$/;

/** The `tel:` href of a stored phone number, or null when the text does not read as exactly one number. */
export function contactTelHref(phone: string): string | null {
  const [text = '', ...others] = phone.split(NUMBER_SEPARATOR).filter((part) => /\d/.test(part));
  // tel: links work most reliably with digits and a leading + only.
  const number = text.replace(TRUNK_ZERO, '$1').replace(/[^\d+]/g, '');
  return others.length === 0 && ONE_NUMBER.test(number) ? `tel:${number}` : null;
}
