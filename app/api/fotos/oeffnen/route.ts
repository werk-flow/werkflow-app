import { PHOTO_TOPICS } from '@/lib/photo-cases/customer-form';
import { FURTHER_TOPIC, PHOTO_SLOTS } from '@/lib/photo-cases/customer-motifs';
import {
  answerCustomer,
  handleLinkRequest,
  photoLinkSchema,
  refuseCall,
  type CustomerLink,
} from '@/lib/photo-cases/customer-route';
import { readPhotoLinkSender } from '@/lib/photo-cases/sender';
import type { AdminClient } from '@/lib/supabase/admin';

/** What the link stands for now: the first sending, or what the office asked for later. */
async function openLink(admin: AdminClient, link: CustomerLink) {
  if (link.further)
    return admin
      .rpc('open_photo_case_round', { p_organization_id: link.organizationId, p_link_hash: link.hash })
      .single();
  // tenant-scope: cross-organization-by-design — the photo link's token row names the organization and the case; the caller has no account
  const { data: isSent, error } = await admin.rpc('open_photo_case', { p_link_hash: link.hash });
  if (error) return { data: null, error };
  return { data: { state: isSent ? 'received' : 'ready' }, error };
}

/**
 * Opens the page behind a photo link: the business it belongs to, and what is still to be sent. A link for something
 * the office asked for later gets that request alone: nothing of what was sent before, not even that there were photos.
 */
export async function POST(request: Request): Promise<Response> {
  return handleLinkRequest(request, photoLinkSchema, async (admin, link) => {
    const { data: opened, error } = await openLink(admin, link);
    if (error) return refuseCall(error, 'photoOpenRoute: the opening failed');
    // The customer gets whom to deal with, as a letter of the business names it, never the rest of the profile.
    const business = await readPhotoLinkSender(admin, { orgId: link.organizationId, isManagerOrAbove: true });
    if (!business)
      return refuseCall({ message: 'sender_unavailable' }, 'photoOpenRoute: business read failed');
    const { state } = opened;
    if (state === 'received' || state === 'withdrawn') return answerCustomer({ state, business });
    if ('round_id' in opened)
      return answerCustomer({
        state,
        business,
        photos: opened.photos,
        request: { id: opened.round_id, text: opened.wanted },
      });
    // After a reload the page ticks these off. It never gets a photo back.
    const { data: photos, error: photosError } = await admin
      .from('photo_case_files')
      .select('id, topic, slot')
      .eq('organization_id', link.organizationId)
      .eq('case_id', link.caseId)
      .is('document_id', null)
      // Until it is sent a case holds one photo per topic and slot, so the limit never cuts one off.
      .limit(PHOTO_TOPICS.length * PHOTO_SLOTS.length);
    if (photosError) return refuseCall(photosError, 'photoOpenRoute: photo read failed');
    return answerCustomer({
      state,
      business,
      photos: photos
        .filter(({ topic }) => topic !== FURTHER_TOPIC)
        .map(({ id, topic, slot }) => ({ id, topic, slot })),
    });
  });
}
