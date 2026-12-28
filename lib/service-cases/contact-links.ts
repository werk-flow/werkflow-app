import { contactTelHref } from '@/lib/clients/contact-phone';
import { routeHref } from '@/lib/ui/contact-links';
import type { ServiceCaseDetail } from './types';

/** Only current facts can start a call or open directions. */
export function caseContactLinks(
  item: Pick<ServiceCaseDetail, 'contactPhone' | 'routeAddress'>,
  stale: boolean,
): { phone: string | null; route: string | null } {
  return {
    phone: !stale && item.contactPhone ? contactTelHref(item.contactPhone) : null,
    route: !stale && item.routeAddress ? routeHref(item.routeAddress) : null,
  };
}
