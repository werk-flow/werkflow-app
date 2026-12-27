import { ArrowRightLeft, MessageSquarePlus, Navigation, Phone, XCircle } from 'lucide-react';

// What the case page and its placeholder both show before and after the read.

export const caseBack = { label: 'Automationen', href: '/automationen' } as const;
export const CONVERT_CASE = { label: 'Umwandeln', icon: ArrowRightLeft } as const;
export const CLOSE_CASE = { label: 'Ohne Auftrag schließen', icon: XCircle } as const;
export const ASK_CUSTOMER = { label: 'Noch etwas anfordern', icon: MessageSquarePlus } as const;
/** Under „Fotos“ of a case with a checked photo, which most of them are. */
export const PHOTO_CHECK_NOTE =
  'Die Hinweise und Angaben unter den Fotos kommen von der KI und können falsch sein.';
export const CALL_CUSTOMER = { label: 'Anrufen', icon: Phone } as const;
export const ROUTE_TO_CUSTOMER = { label: 'Route', icon: Navigation } as const;
