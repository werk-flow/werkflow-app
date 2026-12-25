import { answerCustomer, handleLinkRequest, refuseCall } from '@/lib/photo-cases/customer-route';
import { photoSchema } from '@/lib/photo-cases/photo-upload';

/** Takes a photo back before the case is sent. A repeat, or a photo of another case, changes nothing. */
export async function POST(request: Request): Promise<Response> {
  return handleLinkRequest(request, photoSchema, async (admin, link, { id }) => {
    const { error } = await admin.rpc('remove_photo_case_file', {
      p_organization_id: link.organizationId,
      p_link_hash: link.hash,
      p_file_id: id,
    });
    if (error) return refuseCall(error, 'photoRemoveRoute: remove_photo_case_file failed');
    return answerCustomer({ removed: true });
  });
}
