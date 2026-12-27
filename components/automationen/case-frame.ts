import { ArrowRightLeft, FileText, MessageSquarePlus, Navigation, Phone, XCircle } from 'lucide-react';

// What the case page and its placeholder both show before and after the read.

export const caseBack = { label: 'Automationen', href: '/automationen' } as const;
export const CASE_PDF = { label: 'Als PDF', icon: FileText } as const;
export const CONVERT_CASE = { label: 'Umwandeln', icon: ArrowRightLeft } as const;
export const CLOSE_CASE = { label: 'Ohne Auftrag schließen', icon: XCircle } as const;
export const ASK_CUSTOMER = { label: 'Noch etwas anfordern', icon: MessageSquarePlus } as const;
export const CALL_CUSTOMER = { label: 'Anrufen', icon: Phone } as const;
export const ROUTE_TO_CUSTOMER = { label: 'Route', icon: Navigation } as const;
