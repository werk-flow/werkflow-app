import 'server-only';

import { readCappedBody } from '@/lib/ids/hook-body';
import { logError } from '@/lib/logging';
import { consumeRateLimit, photoPageIpCheck, type RateLimitCheck } from '@/lib/security/rate-limit';
import { verifySameOriginJsonRequest } from '@/lib/security/same-origin';
import { createSupabaseAdminClient, type AdminClient } from '@/lib/supabase/admin';
import { z } from '@/lib/zod';
import { isAutomationReleasedFor } from './release-gate';
import { hashPhotoLinkToken } from './tokens';

// The frame of every route handler behind the page of a photo link (docs/features/automations.md). The
// caller has no account: these handlers read no cookie and set none, and take organization and case only
// from the row of the token's hash. An unknown, expired, used or foreign token and one of an organization
// whose release ended get the one answer `photo_link_invalid`.

const privateHeaders = { 'Cache-Control': 'private, no-store' };
/** The longest form a customer can fill in stays far below it. */
const BODY_LIMIT = 32 * 1024;

const STATUS = {
  forbidden_origin: 403,
  invalid_input: 400,
  photo_link_invalid: 404,
  too_many_from_address: 429,
  too_many_for_link: 429,
  too_many_for_business: 429,
  unavailable: 503,
} as const;
type Refusal = keyof typeof STATUS;

const refuseCustomer = (error: Refusal): Response =>
  Response.json({ error }, { status: STATUS[error], headers: privateHeaders });

export const answerCustomer = (body: Record<string, unknown>): Response =>
  Response.json(body, { headers: privateHeaders });

/** The answer to a failed database call: the one for every token that opens nothing, or a retryable failure. */
export function refuseCall(error: { message: string }, label: string): Response {
  if (error.message === 'photo_link_invalid') return refuseCustomer('photo_link_invalid');
  logError(label, error);
  return refuseCustomer('unavailable');
}

/** Counts one attempt; a limiter that cannot decide refuses. */
async function overLimit(check: RateLimitCheck, refusal: Refusal): Promise<Response | null> {
  const verdict = await consumeRateLimit(check);
  if (verdict === 'allowed') return null;
  return refuseCustomer(verdict === 'limited' ? refusal : 'unavailable');
}

async function readCustomerBody(request: Request): Promise<unknown> {
  const bytes = await readCappedBody(request.body, BODY_LIMIT);
  if (typeof bytes === 'string') return null;
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    // A body that is no JSON fails the schema next, and the caller hears of it as invalid input.
    return null;
  }
}

/** A same-origin JSON request within the limit of its client address, checked against `schema`. */
export async function handleCustomerRequest<Input>(
  request: Request,
  limit: Parameters<typeof photoPageIpCheck>[0],
  schema: z.ZodType<Input>,
  answer: (admin: AdminClient, input: Input) => Promise<Response>,
): Promise<Response> {
  if (!verifySameOriginJsonRequest(request).allowed) return refuseCustomer('forbidden_origin');
  try {
    const limited = await overLimit(photoPageIpCheck(limit, request.headers), 'too_many_from_address');
    if (limited) return limited;
    const parsed = schema.safeParse(await readCustomerBody(request));
    if (!parsed.success) return refuseCustomer('invalid_input');
    return await answer(createSupabaseAdminClient(), parsed.data);
  } catch (error) {
    logError('photoCustomerRoute: unexpected error', error);
    return refuseCustomer('unavailable');
  }
}

/** What every request behind a link carries. A token of any shape is looked up: a malformed one is a dead link. */
export const photoLinkSchema = z.object({ token: z.string() });

/**
 * A request that carries a link's token, within the limits of that link and of its organization. A link that is
 * expired or whose release ended is refused before the organization's limit, so it answers like an unknown one
 * and uses nothing of that limit up. `answer` gets the token's hash, which every database function checks again
 * under its lock.
 */
export function handleLinkRequest<Input extends { token: string }>(
  request: Request,
  schema: z.ZodType<Input>,
  answer: (
    admin: AdminClient,
    link: { hash: string; organizationId: string },
    input: Input,
  ) => Promise<Response>,
): Promise<Response> {
  return handleCustomerRequest(request, 'photo_page_per_ip', schema, async (admin, input) => {
    const hash = hashPhotoLinkToken(input.token);
    const limited = await overLimit({ action: 'photo_page_per_link', subject: hash }, 'too_many_for_link');
    if (limited) return limited;
    // tenant-scope: cross-organization-by-design — the token's hash names its one organization; the caller names none
    const { data, error } = await admin
      .from('photo_case_tokens')
      .select('organization_id')
      .eq('token_hash', hash)
      .gt('expires_at', new Date().toISOString())
      .maybeSingle();
    if (error) return refuseCall(error, 'photoCustomerRoute: token read failed');
    if (!data || !(await isAutomationReleasedFor(data.organization_id)))
      return refuseCustomer('photo_link_invalid');
    const organizationId = data.organization_id;
    return (
      (await overLimit(
        { action: 'photo_page_per_organization', subject: organizationId },
        'too_many_for_business',
      )) ?? answer(admin, { hash, organizationId }, input)
    );
  });
}
