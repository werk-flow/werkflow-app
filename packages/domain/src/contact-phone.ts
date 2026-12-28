const SEPARATOR = ' ?[/.-]? ?';

/** „0152 01234567“: a mobile number can go on with a zero, which is read together with its code. */
const MOBILE_ZERO = String.raw`1[5-7]\d{1,2}\)?${SEPARATOR}0(?=\d{6,7}(?!\d))`;

/** A country code, the „(0)“ people write after it, which is dialed only without the code, and an area code. */
const INTERNATIONAL = String.raw`(?<country>\(?(?:\+|00) ?(?:49|(?!49)[1-9]\d{0,2})\)?)${SEPARATOR}(?:\(0\)${SEPARATOR})?(?<foreignArea>\(?(?:0?${MOBILE_ZERO}|(?:3\d{4}|0?[1-9]\d{0,3})\)?))`;

/** „0221“, „(033203)“, or in pairs „02 21“ and „0 22 34“. */
const NATIONAL = String.raw`(?<area>\(?(?:0${MOBILE_ZERO}|(?:03\d{4}|0[1-9]\d{1,3}|0\d? \d\d|03? \d\d \d\d)\)?))`;

/** „10-12“ after a number are opening hours, not two digits and an extension. */
const HOURS = String.raw`(?:0?[5-9]|1\d|2[0-4])-(?:0?[6-9]|1\d|2[0-4])(?!\D*\d)`;

/** How another number starts: „040“, „0171“ or „0049“, but not „0199“. */
const NEXT_NUMBER = String.raw`0(?:[02-9]\d|1[5-7])`;

/** A further group of digits: never the start of another number, and no two digits before a word („10 Uhr“). */
const group = (longest: number) =>
  String.raw` (?!${NEXT_NUMBER}|${HOURS})(?:\d\d(?! \p{L})|\d{3,${longest}})`;

/** One run of digits, „12345 678“ as in many mobile numbers, or short groups as in „4 71 01 00“ and „392 00 31“. */
const SUBSCRIBER = String.raw`(?<subscriber>(?!0)(?:\d{3,}|\d{5} (?!${NEXT_NUMBER})\d{3}|\d{1,4}(?:${group(4)})*${group(6)}))`;

/** „-23“, or „ 23“ at the very end: the form stores each dash as a space (lib/ui/forgiving-input.ts). */
const EXTENSION = String.raw`(?<extension>-\d{1,5}| (?!${NEXT_NUMBER})\d{1,4}$)`;

/** A German mobile number has no extension: „0171 1234567 24“ was typed as „24h“. */
const MOBILE_AND_MORE = String.raw`\D*(?:(?:\+|00) ?49\)?${SEPARATOR}(?:\(0\)${SEPARATOR})?0?|0)1[5-7]\d{1,2}\)?${SEPARATOR}\d{6,} \d{1,4}$`;

/** Words after the number, such as „(mobil)“ or „- Zentrale“, or a closing mark, never a digit. */
const NOTE = String.raw`(?:[ ,;:(][ ,;:(/-]*\p{L}[^\d+]*|[.,;/ ]*)`;

/** A field that is one phone number as a whole. A form it does not know stays text, so no link dials a wrong number. */
const PHONE = new RegExp(
  String.raw`^(?!${MOBILE_AND_MORE})(?:[^\d+]*(?:${INTERNATIONAL}|${NATIONAL})${SEPARATOR})?${SUBSCRIBER}${EXTENSION}?${NOTE}$`,
  'u',
);

/** At most 15 digits, and no zero after the code of a country whose numbers drop it. */
const DIALED = /^(?!(?:\+|00)4[139]0)(?:\+|00)?\d{1,15}$/;

/** The `tel:` href of a stored phone number, or null when the text does not read as exactly one number. */
export function contactTelHref(phone: string): string | null {
  const text = phone
    .trim()
    .replace(/[^\S\r\n]+/g, ' ')
    .replace(/\p{Pd}/gu, '-');
  const parts = PHONE.exec(text)?.groups;
  if (!parts) return null;
  const { country = '', foreignArea = '', area = '', subscriber = '', extension = '' } = parts;
  // tel: links work most reliably with digits and a leading + only.
  const number = [country, foreignArea, area, subscriber, extension].join('').replace(/[^\d+]/g, '');
  return DIALED.test(number) ? `tel:${number}` : null;
}
