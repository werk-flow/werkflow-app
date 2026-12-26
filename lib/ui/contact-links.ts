// The link targets a phone hands to its own apps, for every surface that shows a contact or a site.

/** A phone number as a `tel:` link target: its digits and plus signs. */
export function phoneHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, '')}`;
}

/** An address as a link the phone opens in its map app. */
export function routeHref(address: string): string {
  return `geo:0,0?q=${encodeURIComponent(address)}`;
}
