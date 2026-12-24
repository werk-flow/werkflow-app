import type { SetAllCookies } from '@supabase/ssr';
import { AuthApiError } from '@supabase/supabase-js';
import { isRejectedIdentity } from '@/lib/auth/identity-errors';

/** Whether Auth's answer to a renewal rejects the session. Reads the code where auth-js reads it (`handleError`). */
async function rejectsSession(response: Response): Promise<boolean> {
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

/**
 * auth-js removes the session after every failed renewal except a 502, 503, 504 or a lost connection, so a
 * rate limit or a 500 would sign the person out. The error never reaches the cookie writer: this pair notes
 * Auth's answer to the renewal and drops the deletion that follows one Auth did not decide.
 *
 * One pair per server client. Never in the browser client: it reads the kept cookie again for Realtime on
 * every `SIGNED_OUT` and would ask Auth for a renewal without end.
 */
export function keepSessionThroughOutage(
  request: typeof fetch,
  writeCookies: SetAllCookies,
): { fetch: typeof fetch; setAll: SetAllCookies } {
  let renewalUndecided = false;

  async function guardedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const response = await request(input, init);
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.searchParams.get('grant_type') === 'refresh_token') {
      renewalUndecided = !response.ok && !(await rejectsSession(response));
    }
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
