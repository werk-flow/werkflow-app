import {
  answerCustomer,
  handleLinkRequest,
  overPhotoLimit,
  refuseCall,
  refuseCustomer,
} from '@/lib/photo-cases/customer-route';
import { PHOTO_MAX_BYTES } from '@/lib/photo-cases/customer-motifs';
import { photoKeys, photoSchema, signPhotoUpload } from '@/lib/photo-cases/photo-upload';
import { z } from '@/lib/zod';

const ticketSchema = photoSchema.extend({ sizeBytes: z.number().int().positive() });

/** Signs the upload of one photo to a staging key, or says that this photo is already stored. */
export async function POST(request: Request): Promise<Response> {
  return handleLinkRequest(request, ticketSchema, async (admin, link, { id, sizeBytes }) => {
    if (sizeBytes > PHOTO_MAX_BYTES) return refuseCustomer('photo_too_large');
    const { data: existing, error: readError } = await admin
      .from('photo_case_files')
      .select('id')
      .eq('organization_id', link.organizationId)
      .eq('case_id', link.caseId)
      .eq('id', id)
      .maybeSingle();
    if (readError) return refuseCall(readError, 'photoTicketRoute: photo read failed');
    if (!existing) {
      const limited = await overPhotoLimit(link);
      if (limited) return limited;
    }
    const { path, upload } = photoKeys(link, id);
    const { data: stored, error } = await admin.rpc('reserve_photo_case_file', {
      p_organization_id: link.organizationId,
      p_link_hash: link.hash,
      p_file_id: id,
      p_upload_paths: [upload, path],
    });
    if (error) return refuseCall(error, 'photoTicketRoute: reserve_photo_case_file failed');
    if (stored) return answerCustomer({ uploadUrl: null });
    // The photo disappeared before the case lock. No upload allowance was taken for this request.
    if (existing) return refuseCustomer('photo_missing');
    return answerCustomer({ uploadUrl: await signPhotoUpload(link, id, sizeBytes) });
  });
}
