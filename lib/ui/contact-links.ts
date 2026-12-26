// The link targets a phone hands to its own apps, for every surface that shows a contact or a site.

/** Dial the first number, ignoring labels before it and notes after it. */
export function phoneHref(phone: string): string {
  const text = phone
    .replace(/^[^\d+]*/, '')
    .replace(/^((?:\+|00)\s*\d{1,3}\)?)[\s./-]*\(0\)/, '$1')
    .replace(/\b(?:oder|und)\b/gi, '/')
    .replace(/\b\d{1,2}(?:\s*[-–:.]\s*\d{1,2}){0,3}\s*(?=Uhr\b)/i, '')
    .replace(/\p{L}.*/su, '');

  let number = text.startsWith('+') ? '+' : '';
  for (const part of text.split(/[/,;|\r\n]/)) {
    // A German area code alone can have six digits in national notation.
    const national = number.replace(/^(?:\+|00)49/, '0');
    if (national.length >= 7 && /^\s*(?:\(\s*)?[0+]/.test(part)) break;
    number += part.replace(/\D/g, '');
  }
  return `tel:${number}`;
}

/** An address as a link the phone opens in its map app. */
export function routeHref(address: string): string {
  return `geo:0,0?q=${encodeURIComponent(address)}`;
}
