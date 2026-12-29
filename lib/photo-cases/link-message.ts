// What the office sends a customer with a photo link. WerkFlow sends nothing: each address opens the
// office's own app with the finished message.

export type PhotoLinkSender = { name: string; phone: string | null };

const PHOTO_LINK_SUBJECT = 'Fotos für unseren Besuch';

/** Why the office sends a link: the first one, a further one before anything was sent, or something is missing. */
export type PhotoLinkOccasion = 'first' | 'further' | 'missing';

const ASKS: Readonly<Record<PhotoLinkOccasion, string>> = {
  first:
    'bitte schicken Sie uns vor unserem Besuch ein paar Fotos. Über diesen Link geht das direkt vom Handy:',
  further:
    'uns fehlen noch Ihre Fotos für unseren Besuch. Über diesen Link können Sie sie direkt vom Handy schicken:',
  // What is missing stands on the page only: a message may be read or passed on by anybody.
  missing:
    'uns fehlt noch etwas zu Ihrer Anfrage. Über diesen Link sehen Sie, was es ist, und können es direkt vom Handy schicken:',
};

/** The finished message to the customer. */
export function photoLinkMessage(link: {
  url: string;
  sender: PhotoLinkSender;
  occasion: PhotoLinkOccasion;
}): string {
  return [
    'Guten Tag,',
    '',
    ASKS[link.occasion],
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
