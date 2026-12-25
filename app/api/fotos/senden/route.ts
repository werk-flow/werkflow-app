import { customerEntrySchema, customerRequest } from '@/lib/photo-cases/customer-form';
import {
  answerCustomer,
  handleLinkRequest,
  photoLinkSchema,
  refuseCall,
} from '@/lib/photo-cases/customer-route';
import { rpcArgs } from '@/lib/supabase/rpc-args';

const sentSchema = photoLinkSchema.extend(customerEntrySchema.shape);

/** Sends what the customer entered: the case becomes an open Anfrage. A repeat changes nothing and says so. */
export async function POST(request: Request): Promise<Response> {
  return handleLinkRequest(request, sentSchema, async (admin, link, entry) => {
    const { summary, details, address, phone, answers } = customerRequest(entry);
    const { data: repeated, error } = await admin.rpc(
      'send_photo_case',
      rpcArgs('send_photo_case', {
        p_link_hash: link.hash,
        p_topic: entry.topic,
        p_answers: answers,
        p_summary: summary,
        p_details: details,
        p_phone: phone,
        p_address: address,
      }),
    );
    if (error) return refuseCall(error, 'photoSendRoute: send_photo_case failed');
    return answerCustomer({ repeated });
  });
}
