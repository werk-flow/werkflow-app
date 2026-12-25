// What the office sends a customer with a photo link. WerkFlow sends nothing: each address opens the
// office's own app with the finished message.

export type PhotoLinkSender = { name: string; phone: string | null };

export const PHOTO_LINK_SUBJECT = 'Fotos für unseren Besuch';

/** The finished message to the customer; `further` is a link after the first one. */
export function photoLinkMessage(link: { url: string; sender: PhotoLinkSender; further: boolean }): string {
  const ask = link.further
    ? 'uns fehlen noch Ihre Fotos für unseren Besuch. Über diesen Link können Sie sie direkt vom Handy schicken:'
    : 'bitte schicken Sie uns vor unserem Besuch ein paar Fotos. Über diesen Link geht das direkt vom Handy:';
  return [
    'Guten Tag,',
    '',
    ask,
    link.url,
    '',
    'Der Link gilt 14 Tage.',
    '',
    'Mit freundlichen Grüßen',
    link.sender.name,
    ...(link.sender.phone ? [`Telefon: ${link.sender.phone}`] : []),
  ].join('\n');
}

/** A phone number with its country code and digits only, as WhatsApp takes it; null when it names no country. */
function internationalDigits(phone: string): string | null {
  const compact = phone.replace(/\(0\)/g, '').replace(/[^\d+]/g, '');
  if (compact.startsWith('+')) return compact.slice(1);
  if (compact.startsWith('00')) return compact.slice(2);
  // A number written with one leading zero is a German one.
  return compact.startsWith('0') ? `49${compact.slice(1)}` : null;
}

/** The addresses that open WhatsApp, the mail app and the messages app with the message. */
export function photoLinkAddresses(
  message: string,
  customerPhone: string | null,
): { whatsApp: string; mail: string; sms: string } {
  const text = encodeURIComponent(message);
  const digits = customerPhone === null ? null : internationalDigits(customerPhone);
  return {
    whatsApp: `https://wa.me/${digits ?? ''}?text=${text}`,
    mail: `mailto:?subject=${encodeURIComponent(PHOTO_LINK_SUBJECT)}&body=${text}`,
    // „?&“ opens the message on iOS and on Android.
    sms: `sms:${digits === null ? '' : `+${digits}`}?&body=${text}`,
  };
}
