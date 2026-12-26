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
    return answerCustomer({ state: received ? 'received' : 'ready', business });
  });
}
