import { customerEntrySchema, customerRequest, type CustomerEntry } from '@/lib/photo-cases/customer-form';
import {
  answerCustomer,
  handleLinkRequest,
  photoLinkSchema,
  refuseCall,
  refuseCustomer,
  type CustomerLink,
} from '@/lib/photo-cases/customer-route';
import { furtherAnswerSchema, type FurtherAnswer } from '@/lib/photo-cases/further-request';
import type { AdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { z } from '@/lib/zod';

const sentSchema = z.union([
  photoLinkSchema.extend(customerEntrySchema.shape),
  photoLinkSchema.extend(furtherAnswerSchema.shape),
]);

/** The first sending: the case becomes an open Anfrage. */
function sendEntry(admin: AdminClient, link: CustomerLink, entry: CustomerEntry) {
  const { summary, details, address, phone, answers } = customerRequest(entry);
  // tenant-scope: cross-organization-by-design — the photo link's token row names the organization and the case; the caller has no account
  return admin.rpc(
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
}

/** The answer to what the office asked for later: it goes to the same Anfrage. */
const sendAnswer = (admin: AdminClient, link: CustomerLink, { requestId, text, photoIds }: FurtherAnswer) =>
  admin.rpc(
    'send_photo_case_round',
    rpcArgs('send_photo_case_round', {
      p_organization_id: link.organizationId,
      p_link_hash: link.hash,
      p_round_id: requestId,
      p_answer: text || null,
      p_photo_ids: photoIds,
    }),
  );

/** Sends what the customer entered. A repeat changes nothing and says so. */
export async function POST(request: Request): Promise<Response> {
  return handleLinkRequest(request, sentSchema, async (admin, link, sent) => {
    const isAnswer = 'requestId' in sent;
    if (isAnswer !== link.further) return refuseCustomer('invalid_input');
    const { data: repeated, error } = await ('requestId' in sent
      ? sendAnswer(admin, link, sent)
      : sendEntry(admin, link, sent));
    if (error) return refuseCall(error, 'photoSendRoute: the sending failed');
    return answerCustomer({ repeated });
  });
}
