import 'server-only';

import { formatSiteRowAddress, type ClientSiteRow, type ClientContactRow } from '@/lib/clients/types';
import { logError } from '@/lib/logging';
import type { ServiceManagerContext } from './manager-context';
import type { ServiceCaseDetail } from './types';

type ServiceContact = Pick<ClientContactRow, 'name' | 'phone' | 'site_id' | 'is_active'>;

export async function readServiceContact(
  context: Pick<ServiceManagerContext, 'admin' | 'organizationId'>,
  clientId: string,
  contactId: string | null,
): Promise<{ data: ServiceContact | null; error: { code: string } | null }> {
  return contactId
    ? context.admin
        .from('client_contacts')
        .select('name, phone, site_id, is_active')
        .eq('client_id', clientId)
        .eq('id', contactId)
        .eq('organization_id', context.organizationId)
        .maybeSingle()
    : { data: null, error: null };
}

export function serviceContactFacts(
  site: Pick<ClientSiteRow, 'id' | 'name' | 'street' | 'city' | 'postal_code'>,
  contact: ServiceContact | null,
): Pick<ServiceCaseDetail, 'siteName' | 'siteAddress' | 'contactPhone' | 'routeAddress'> {
  const phone =
    contact?.is_active && (contact.site_id === null || contact.site_id === site.id)
      ? contact.phone?.trim()
      : null;
  const siteAddress = formatSiteRowAddress(site);
  return {
    siteName: site.name,
    siteAddress,
    contactPhone: phone && /\d/.test(phone) ? phone : null,
    routeAddress: site.street?.trim() && (site.city?.trim() || site.postal_code?.trim()) ? siteAddress : null,
  };
}

export type SiteContact = ReturnType<typeof serviceContactFacts> & { contactName: string | null };

/** One site and its own primary contact, never another contact in its place. Null when a read fails. */
export async function readSiteContact(
  context: Pick<ServiceManagerContext, 'admin' | 'organizationId'>,
  clientId: string,
  siteId: string,
): Promise<SiteContact | null> {
  const site = await context.admin
    .from('client_sites')
    .select('id, name, street, city, postal_code, primary_contact_id')
    .eq('organization_id', context.organizationId)
    .eq('client_id', clientId)
    .eq('id', siteId)
    .maybeSingle();
  if (!site.data) {
    logError('readSiteContact: site read failed', site.error ?? 'site_missing');
    return null;
  }
  const contact = await readServiceContact(context, clientId, site.data.primary_contact_id);
  if (contact.error) {
    logError('readSiteContact: contact read failed', contact.error);
    return null;
  }
  const facts = serviceContactFacts(site.data, contact.data);
  return {
    ...facts,
    contactName: facts.contactPhone ? (contact.data?.name ?? null) : null,
    siteAddress: facts.siteAddress || 'Adresse nicht erfasst',
  };
}
