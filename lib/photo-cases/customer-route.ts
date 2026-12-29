import 'server-only';

import type { PostgrestError } from '@supabase/supabase-js';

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
  photo_case_received: 409,
  photo_case_withdrawn: 409,
  photo_missing: 409,
  photo_too_large: 413,
  photo_refused: 422,
  too_many_from_address: 429,
  too_many_for_link: 429,
  too_many_for_business: 429,
  too_many_photos_for_link: 429,
  too_many_photos_for_case: 429,
  too_many_photos_for_business: 429,
  unavailable: 503,
} as const;
type Refusal = keyof typeof STATUS;

export const refuseCustomer = (error: Refusal): Response =>
  Response.json({ error }, { status: STATUS[error], headers: privateHeaders });

export const answerCustomer = (body: Record<string, unknown>): Response =>
  Response.json(body, { headers: privateHeaders });

/** The refusals of the database functions a customer's call reaches. */
const callRefusalSchema = z.enum([
  'photo_link_invalid',
  'photo_case_received',
  'photo_case_withdrawn',
  'photo_missing',
]);

/** The answer to a failed database call: its refusal, one for every token that opens nothing, or a retryable failure. */
export function refuseCall(error: { message: string }, label: string): Response {
  const refusal = callRefusalSchema.safeParse(error.message);
  if (refusal.success) return refuseCustomer(refusal.data);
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

/**
 * What a link's row says: the token's hash, the one organization and case it opens, and whether it was given for
 * something the office asked for later. Such a link shows nothing of the first round, and no other one shows a later one.
 */
export type CustomerLink = { hash: string; organizationId: string; caseId: string; further: boolean };

/** Counts one photo against its link, its case and its organization, before anything of it is stored. */
export async function overPhotoLimit({
  hash,
  organizationId,
  caseId,
}: CustomerLink): Promise<Response | null> {
  return (
    (await overLimit({ action: 'photo_upload_per_link', subject: hash }, 'too_many_photos_for_link')) ??
    (await overLimit({ action: 'photo_upload_per_case', subject: caseId }, 'too_many_photos_for_case')) ??
    overLimit(
      { action: 'photo_upload_per_organization', subject: organizationId },
      'too_many_photos_for_business',
    )
  );
}

/** The case a link's hash opens now, or null for a dead link and one of an organization whose release ended. */
export async function openedLink(
  admin: AdminClient,
  hash: string,
): Promise<{ link: CustomerLink | null } | { error: PostgrestError }> {
  // tenant-scope: cross-organization-by-design — the token's hash names its one organization; the caller names none
  const { data, error } = await admin
    .from('photo_case_tokens')
    .select('organization_id, case_id, round_id')
    .eq('token_hash', hash)
    .gt('expires_at', new Date().toISOString())
    .maybeSingle();
  if (error) return { error };
  if (!data || !(await isAutomationReleasedFor(data.organization_id))) return { link: null };
  return {
    link: {
      hash,
      organizationId: data.organization_id,
      caseId: data.case_id,
      further: data.round_id !== null,
    },
  };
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
  answer: (admin: AdminClient, link: CustomerLink, input: Input) => Promise<Response>,
): Promise<Response> {
  return handleCustomerRequest(request, 'photo_page_per_ip', schema, async (admin, input) => {
    const hash = hashPhotoLinkToken(input.token);
    const limited = await overLimit({ action: 'photo_page_per_link', subject: hash }, 'too_many_for_link');
    if (limited) return limited;
    const opened = await openedLink(admin, hash);
    if ('error' in opened) return refuseCall(opened.error, 'photoCustomerRoute: token read failed');
    const { link } = opened;
    if (!link) return refuseCustomer('photo_link_invalid');
    return (
      (await overLimit(
        { action: 'photo_page_per_organization', subject: link.organizationId },
        'too_many_for_business',
      )) ?? answer(admin, link, input)
    );
  });
}
