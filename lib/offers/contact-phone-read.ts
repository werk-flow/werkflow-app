import 'server-only';

import { contactTelHref } from '@/lib/clients/contact-phone';
import { logError } from '@/lib/logging';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

/** The number the office calls about an offer, and whose it is; `failed` while it cannot be read. */
export type OfferPhone = { contactId: string; phone: string; href: string } | null | 'failed';

/**
 * The phone of the contact an offer names, and of nobody else: another person's number would not reach
 * who the offer went to. It is keyed by the offer, so it runs beside the page's snapshot, not after it:
 * `phoneOfContact` drops it where the snapshot names another contact.
 * The caller has established Admin or Büro of the organization.
 */
export async function readOfferPhone(organizationId: string, offerId: string): Promise<OfferPhone> {
  try {
    const { data, error } = await createSupabaseAdminClient()
      .from('offers')
      // The contact's foreign key holds the organization too, so the offer's scope is the contact's.
      .select('contact:client_contacts!offers_contact_fk(id, phone, is_active)')
      .eq('organization_id', organizationId)
      .eq('id', offerId)
      .maybeSingle();
    if (error) throw error;
    const contact = data?.contact;
    const phone = contact?.is_active ? contact.phone?.trim() : null;
    const href = phone ? contactTelHref(phone) : null;
    return contact && phone && href ? { contactId: contact.id, phone, href } : null;
  } catch (error) {
    logError('angebot.contact_phone_read_failed', error);
    return 'failed';
  }
}

/** The number for the contact the page names: one read around a change of contact can hold the other's. */
export function phoneOfContact(phone: OfferPhone, contact: { id: string } | null): OfferPhone {
  return phone === 'failed' || phone?.contactId === contact?.id ? phone : null;
}
