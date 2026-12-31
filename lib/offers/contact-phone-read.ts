import 'server-only';

import { contactTelHref } from '@/lib/clients/contact-phone';
import { logError } from '@/lib/logging';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

/** The number the office calls about an offer; `failed` while it cannot be read. */
export type OfferPhone = { phone: string; href: string } | null | 'failed';

/**
 * The phone of the contact an offer names, and of nobody else: another person's number would not reach
 * who the offer went to. It is keyed by the offer, so it runs beside the page's snapshot, not after it.
 * The caller has established Admin or Büro of the organization.
 */
export async function readOfferPhone(organizationId: string, offerId: string): Promise<OfferPhone> {
  try {
    const { data, error } = await createSupabaseAdminClient()
      .from('offers')
      // The contact's foreign key holds the organization too, so the offer's scope is the contact's.
      .select('contact:client_contacts!offers_contact_fk(phone, is_active)')
      .eq('organization_id', organizationId)
      .eq('id', offerId)
      .maybeSingle();
    if (error) throw error;
    const phone = data?.contact?.is_active ? data.contact.phone?.trim() : null;
    const href = phone ? contactTelHref(phone) : null;
    return phone && href ? { phone, href } : null;
  } catch (error) {
    logError('angebot.contact_phone_read_failed', error);
    return 'failed';
  }
}
