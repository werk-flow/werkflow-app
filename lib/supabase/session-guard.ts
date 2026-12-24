import type { SetAllCookies } from '@supabase/ssr';
import { AuthApiError } from '@supabase/supabase-js';
import { isRejectedIdentity } from '@/lib/auth/identity-errors';

// auth-js removes the session after every failed renewal except a 502, 503, 504 or a lost connection, so a
// rate limit or a 500 would sign the person out. Each kind of client prevents that in its own way.

function isRenewal(input: RequestInfo | URL): boolean {
  const url = new URL(input instanceof Request ? input.url : input);
  return url.searchParams.get('grant_type') === 'refresh_token';
}

/** What Auth decided about the session, as auth-js reads it: a whole session or a rejection. Null when it did not. */
async function decisionOf(response: Response): Promise<Response | null> {
  const { ok, status } = response;
  const body: unknown = await response
    .clone()
    .json()
    .catch(() => null);
  if (typeof body !== 'object' || body === null) return null;
  const fields: ReadonlyMap<string, unknown> = new Map(Object.entries(body));
  if (ok) {
    const whole = ['access_token', 'refresh_token', 'expires_in', 'user'].every((name) => fields.get(name));
    return whole ? response : null;
  }
  if (status < 400 || status > 499 || status === 429) return null;
  const code = [fields.get('code'), fields.get('error_code')].find(
    (value) => typeof value === 'string' && isRejectedIdentity(new AuthApiError('', status, value)),
  );
  return code ? new Response(JSON.stringify({ error_code: code }), { status }) : null;
}

/**
 * For a server client. The error never reaches the cookie writer: this pair notes that Auth did not decide and
 * drops the one deletion that follows. One pair per client. In the browser the kept cookie would loop:
 * supabase-js reads it again for Realtime on every `SIGNED_OUT` and asks for a renewal.
 */
export function keepSessionThroughOutage(
  request: typeof fetch,
  writeCookies: SetAllCookies,
): { fetch: typeof fetch; setAll: SetAllCookies } {
  let deletionToDrop = false;

  async function guardedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const response = await request(input, init);
    if (!isRenewal(input)) return response;
    const decision = await decisionOf(response);
    deletionToDrop = decision === null;
    // Without its body, so that auth-js finds no rejection in it either.
    return decision ?? new Response('{}', { status: response.ok ? 500 : response.status });
  }

  return {
    fetch: Object.assign(guardedFetch, { preconnect: request.preconnect }),
    setAll(cookies) {
      // A stored session also empties its surplus chunks; only a deletion writes nothing but empty values.
      if (deletionToDrop && cookies.every(({ value }) => value === '')) {
        deletionToDrop = false;
        return;
      }
      return writeCookies(cookies);
    },
  };
}

/**
 * For the browser client. auth-js gets an undecided renewal as a 503, which it treats as an outage: it keeps the
 * session, says no `SIGNED_OUT` and pauses between its attempts. A server client would hold its request for the
 * 25 seconds of those attempts.
 *
 * An answer counts only while the renewed token is the stored one. After a sign-in or another tab's renewal
 * auth-js gets the session stored now; after a sign-out, nothing.
 */
export function guardBrowserRenewals(
  request: typeof fetch,
  readStoredSession: () => Promise<string | null>,
): typeof fetch {
  const outage = () => new Response(null, { status: 503 });

  async function guardedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    if (!isRenewal(input)) return request(input, init);
    // auth-js writes the request, `{"refresh_token":"…"}`, and the stored session with `JSON.stringify`.
    const token = String(init?.body).slice(1, -1);
    const replacement = async () => {
      const stored = await readStoredSession();
      if (stored === null) return outage();
      return stored.includes(token) ? null : new Response(stored);
    };
    const replaced = await replacement();
    if (replaced) return replaced;
    const decision = await decisionOf(await request(input, init));
    return (await replacement()) ?? decision ?? outage();
  }
  return Object.assign(guardedFetch, { preconnect: request.preconnect });
}
