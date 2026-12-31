import { answerCustomer, handleCustomerRequest, refuseCall } from '@/lib/photo-cases/customer-route';
import { redeemableCode } from '@/lib/photo-cases/tokens';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

const codeSchema = z.object({ code: z.string().max(40), attemptKey: uuidSchema });

/** Exchanges a code the office read out for a link. It works once; a repeat of the same attempt names the same link. */
export async function POST(request: Request): Promise<Response> {
  return handleCustomerRequest(request, 'photo_code_per_ip', codeSchema, async (admin, input) => {
    const { codeHash, token, tokenHash } = redeemableCode(input.code, input.attemptKey);
    // tenant-scope: cross-organization-by-design — the code's token row names the organization and the case; the caller has no account
    const { error } = await admin.rpc('redeem_photo_case_code', {
      p_code_hash: codeHash,
      p_link_hash: tokenHash,
    });
    if (error) return refuseCall(error, 'photoCodeRoute: redeem_photo_case_code failed');
    return answerCustomer({ token });
  });
}
