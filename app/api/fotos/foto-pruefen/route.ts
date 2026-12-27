import { checkPhoto } from '@/lib/photo-cases/check-photo';
import { answerCustomer, handleLinkRequest, refuseCall } from '@/lib/photo-cases/customer-route';
import { photoSchema } from '@/lib/photo-cases/photo-upload';

/** The check's time with its ledger writes at their limits (lib/ai/limits.test.ts). */
export const maxDuration = 40;

/** Checks a stored photo of the link's case. The page asks after the photo arrived and never waits for the answer. */
export async function POST(request: Request): Promise<Response> {
  return handleLinkRequest(request, photoSchema, async (admin, link, { id }) => {
    const checked = await checkPhoto(admin, link, id);
    if ('error' in checked) return refuseCall(checked.error, 'photoCheckRoute: the check failed');
    return answerCustomer(checked);
  });
}
