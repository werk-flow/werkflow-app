import { Navigation, Phone } from 'lucide-react';

import { routeHref } from '@/lib/ui/contact-links';
import type { RecordAction } from './record-actions';

// Calling the customer and finding the way, as a record's quick actions and as their placeholders.

export const CALL_CUSTOMER = { label: 'Anrufen', icon: Phone } as const;
export const ROUTE_TO_CUSTOMER = { label: 'Route', icon: Navigation } as const;

/** Each action stands only when its target is known. `callHref` is the finished call link of `person`. */
export function contactActions({
  person,
  callHref,
  address,
}: {
  person: string;
  callHref: string | null;
  address: string | null;
}): RecordAction[] {
  return [
    ...(callHref
      ? [{ ...CALL_CUSTOMER, id: 'anrufen', href: callHref, accessibleName: `${person} anrufen` }]
      : []),
    ...(address
      ? [
          {
            ...ROUTE_TO_CUSTOMER,
            id: 'route',
            href: routeHref(address),
            accessibleName: `Route zu ${address} öffnen`,
          },
        ]
      : []),
  ];
}
