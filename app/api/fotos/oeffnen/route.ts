import { PHOTO_TOPICS } from '@/lib/photo-cases/customer-form';
import { PHOTO_SLOTS } from '@/lib/photo-cases/customer-motifs';
import {
  answerCustomer,
  handleLinkRequest,
  photoLinkSchema,
  refuseCall,
} from '@/lib/photo-cases/customer-route';
import { readPhotoLinkSender } from '@/lib/photo-cases/sender';

/** Opens the page behind a photo link: the business it belongs to, and whether everything was already sent. */
export async function POST(request: Request): Promise<Response> {
  return handleLinkRequest(request, photoLinkSchema, async (admin, link) => {
    const { data: received, error } = await admin.rpc('open_photo_case', { p_link_hash: link.hash });
    if (error) return refuseCall(error, 'photoOpenRoute: open_photo_case failed');
    // The customer gets the two lines the office's message already named, never the rest of the profile.
    const business = await readPhotoLinkSender(admin, { orgId: link.organizationId, isManagerOrAbove: true });
    if (!business)
      return refuseCall({ message: 'sender_unavailable' }, 'photoOpenRoute: business read failed');
    if (received) return answerCustomer({ state: 'received', business });
    // After a reload the page ticks these off. It never gets a photo back.
    const { data: photos, error: photosError } = await admin
      .from('photo_case_files')
      .select('id, topic, slot')
      .eq('organization_id', link.organizationId)
      .eq('case_id', link.caseId)
      // The table holds one photo per case, topic and slot, so the limit never cuts one off.
      .in('slot', PHOTO_SLOTS)
      .limit(PHOTO_TOPICS.length * PHOTO_SLOTS.length);
    if (photosError) return refuseCall(photosError, 'photoOpenRoute: photo read failed');
    return answerCustomer({
      state: 'ready',
      business,
      photos: photos.map(({ id, topic, slot }) => ({ id, topic, slot })),
    });
  });
}
