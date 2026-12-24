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
    const [access, refresh, lifetime, user] = ['access_token', 'refresh_token', 'expires_in', 'user'].map(
      (name) => fields.get(name),
    );
    const tokens = [access, refresh].every((token) => typeof token === 'string' && token !== '');
    return tokens && typeof lifetime === 'number' && lifetime > 0 && typeof user === 'object' && user
      ? response
      : null;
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

/** The refresh token of a renewal's request or answer, or of a stored session. */
function refreshTokenIn(json: string | null): unknown {
  const value: unknown = json && JSON.parse(json);
  return typeof value === 'object' && value && 'refresh_token' in value ? value.refresh_token : null;
}

/**
 * For the browser client. auth-js gets an undecided renewal as a 503, which it treats as an outage: it keeps the
 * session, says no `SIGNED_OUT` and pauses between its attempts. A server client would hold its request for the
 * 25 seconds of those attempts.
 *
 * An answer counts while the token it renewed is the stored one. Once another session replaced it, what began for
 * the old one must fail: with the new session as its answer, a sign-out would end that one at Auth. A success also
 * counts when its own token is the stored one: the proxy renewed at the same time and its cookie came first. Auth
 * gives the active token to a second renewal of the same one, so only the same session can match.
 */
export function guardBrowserRenewals(
  request: typeof fetch,
  readStoredSession: () => Promise<string | null>,
): typeof fetch {
  async function guardedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    if (!isRenewal(input)) return request(input, init);
    const renewed = refreshTokenIn(String(init?.body));
    const storedToken = async () => refreshTokenIn(await readStoredSession());
    const decision = (await storedToken()) === renewed ? await decisionOf(await request(input, init)) : null;
    const issued = decision?.ok ? refreshTokenIn(await decision.clone().text()) : renewed;
    const counts = decision && [renewed, issued].includes(await storedToken());
    return counts ? decision : new Response(null, { status: 503 });
  }
  return Object.assign(guardedFetch, { preconnect: request.preconnect });
}
