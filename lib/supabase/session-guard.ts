import type { SetAllCookies } from '@supabase/ssr';
import { AuthApiError } from '@supabase/supabase-js';
import { isRejectedIdentity } from '@/lib/auth/identity-errors';

function isRenewal(input: RequestInfo | URL): boolean {
  const url = new URL(input instanceof Request ? input.url : input);
  return url.searchParams.get('grant_type') === 'refresh_token';
}

/** Whether Auth renewed the session or rejected it. Reads the code where auth-js reads it (`handleError`). */
async function decidesSession(response: Response): Promise<boolean> {
  if (response.ok) return true;
  const body: unknown = await response
    .clone()
    .json()
    .catch(() => null);
  if (typeof body !== 'object' || body === null) return false;
  let code: unknown;
  if ('error_code' in body) code = body.error_code;
  if (response.headers.has('x-supabase-api-version') && 'code' in body && typeof body.code === 'string') {
    code = body.code;
  }
  return typeof code === 'string' && isRejectedIdentity(new AuthApiError('', response.status, code));
}

// auth-js removes the session after every failed renewal except a 502, 503, 504 or a lost connection, so a
// rate limit or a 500 would sign the person out. Each kind of client prevents that in its own way.

/**
 * For a server client. The error never reaches the cookie writer: this pair notes Auth's answer to the renewal
 * and drops the deletion that follows one Auth did not decide. One pair per client. In the browser the kept
 * cookie would loop: supabase-js reads it again for Realtime on every `SIGNED_OUT` and asks for a renewal.
 */
export function keepSessionThroughOutage(
  request: typeof fetch,
  writeCookies: SetAllCookies,
): { fetch: typeof fetch; setAll: SetAllCookies } {
  let renewalUndecided = false;

  async function guardedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const response = await request(input, init);
    if (isRenewal(input)) renewalUndecided = !(await decidesSession(response));
    return response;
  }

  return {
    fetch: Object.assign(guardedFetch, { preconnect: request.preconnect }),
    setAll(cookies) {
      // A stored session also empties its surplus chunks; only a deletion writes nothing but empty values.
      if (renewalUndecided && cookies.every(({ value }) => value === '')) return;
      return writeCookies(cookies);
    },
  };
}

/**
 * For the browser client. auth-js gets an undecided renewal as a 503, which it treats as an outage: it keeps the
 * session, says no `SIGNED_OUT` and pauses between its attempts. A server client would hold its request for the
 * 25 seconds of those attempts.
 */
export function undecidedRenewalAsOutage(request: typeof fetch): typeof fetch {
  async function translatedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const response = await request(input, init);
    if (!isRenewal(input) || (await decidesSession(response))) return response;
    return new Response(null, { status: 503 });
  }
  return Object.assign(translatedFetch, { preconnect: request.preconnect });
}
