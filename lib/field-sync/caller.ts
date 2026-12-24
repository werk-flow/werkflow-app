import 'server-only';

import type { ActionFailure, ActionResult } from '@/lib/action-result';
import { AuthUnavailableError, isRejectedIdentity } from '@/lib/auth/identity-errors';
import { getUserWithMemberships, type VerifiedCaller } from '@/lib/data/cached';
import { verifySameOriginJsonRequest } from '@/lib/security/same-origin';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { resolveActiveContextForUser, type ActionContext } from '@/lib/org/action-context';
import { uuidSchema } from '@/lib/validation/uuid';
import { FORBIDDEN, INVALID, type FieldSyncVerdict } from '@werkflow/contracts/outcomes';

// The caller of a field sync request (decision record 0010): the Supabase
// session cookie of the web app or an `Authorization: Bearer` access token of
// a native client. Both resolve to the same verified user id; the request
// then establishes the active organization and role from that user's current
// memberships (`resolveActiveContextForUser`). Nothing a device stored counts
// as proof.

/** `verified` carries the memberships that came with a cookie's check; a bearer token's are read afterwards. */
type FieldSyncIdentity = ActionResult<
  { userId: string; verified?: VerifiedCaller },
  'unauthenticated' | 'forbidden_origin'
>;

const BEARER_PATTERN = /^Bearer ([^\s]+)$/;

/**
 * The verified user of a request. A request with an `Authorization` header is
 * judged by that header alone; a cookie request must be a same-origin JSON
 * request first. Throws `AuthUnavailableError` when Auth cannot answer: that
 * is a retry, never a sign-out and never access.
 */
async function identifyFieldSyncCaller(request: Request): Promise<FieldSyncIdentity> {
  const authorization = request.headers.get('authorization');
  if (authorization !== null) {
    const token = BEARER_PATTERN.exec(authorization)?.[1];
    if (token === undefined) return { success: false, error: 'unauthenticated' };
    const { data, error } = await createSupabaseAdminClient().auth.getUser(token);
    if (error) {
      if (isRejectedIdentity(error)) return { success: false, error: 'unauthenticated' };
      throw new AuthUnavailableError();
    }
    return { success: true, userId: data.user.id };
  }
  if (!verifySameOriginJsonRequest(request).allowed) return { success: false, error: 'forbidden_origin' };
  const verified = await getUserWithMemberships();
  return verified
    ? { success: true, userId: verified.user.id, verified }
    : { success: false, error: 'unauthenticated' };
}

/** The header a native client names its organization in (decision 0013, "API" point 4). */
const ORGANIZATION_HEADER = 'X-WerkFlow-Organization';

/** A request refused as a whole, with the status and verdict its handler answers. */
type FieldSyncRefusal = ActionFailure<'refused'> & {
  extra: { status: 400 | 401 | 403; verdict: FieldSyncVerdict };
};

export type FieldSyncContext = { success: true; context: ActionContext } | FieldSyncRefusal;

function contextRefusal(status: 400 | 401 | 403, verdict: FieldSyncVerdict): FieldSyncRefusal {
  return { success: false, error: 'refused', extra: { status, verdict } };
}

/**
 * The verified caller of a field sync request with its active organization
 * and role. `X-WerkFlow-Organization` is a hint: it selects only among the
 * caller's current memberships and never grants one. A malformed header is
 * `invalid`; a caller without a current membership, a revoked one included,
 * is `forbidden` for the whole request.
 */
export async function resolveFieldSyncContext(request: Request): Promise<FieldSyncContext> {
  const caller = await identifyFieldSyncCaller(request);
  if (!caller.success) {
    return caller.error === 'forbidden_origin'
      ? contextRefusal(403, FORBIDDEN)
      : contextRefusal(401, { outcome: 'retry', code: 'unauthenticated' });
  }
  const organizationHint = request.headers.get(ORGANIZATION_HEADER);
  if (organizationHint !== null && !uuidSchema.safeParse(organizationHint).success)
    return contextRefusal(400, INVALID);
  const context = await resolveActiveContextForUser(
    caller.userId,
    organizationHint?.toLowerCase(),
    caller.verified,
  );
  if (!context.success) return contextRefusal(403, FORBIDDEN);
  return { success: true, context: context.context };
}
