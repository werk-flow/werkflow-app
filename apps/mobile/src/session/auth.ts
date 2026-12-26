import { uuidSchema } from '@werkflow/contracts/uuid';
import { z } from '@werkflow/contracts/zod';
import { createClient, isAuthSessionMissingError, type AuthError, type Session } from '@supabase/supabase-js';
import type { SessionTokens } from './session-store';

/** Longer than a slow mobile network needs, short enough that nobody waits on a dead one. */
export const REQUEST_TIMEOUT_MS = 15_000;

/** Why no answer about the person came: the phone reached no server, or the server had a problem. */
export type NoAnswer = 'offline' | 'failed';
type Granted = { kind: 'session'; tokens: SessionTokens };
export type SignInResult = Granted | { kind: 'wrong_credentials' | 'unconfirmed_email' | NoAnswer };
export type RefreshResult = Granted | { kind: 'rejected' | NoAnswer };

const WRONG_CREDENTIALS = new Set(['invalid_credentials', 'validation_failed', 'user_banned']);

/**
 * The codes with which Supabase Auth ends a session. Any other failure says nothing about the person.
 * lib/auth/phone-identity-codes.test.ts holds them equal to the server's list.
 */
const ENDED_SESSION = new Set([
  'bad_jwt',
  'user_not_found',
  'session_not_found',
  'session_expired',
  'refresh_token_not_found',
  'refresh_token_already_used',
  'user_banned',
  'validation_failed',
]);

/**
 * Whether Auth ended the session. lib/auth/phone-identity-codes.test.ts holds it against the server's reading.
 * @internal
 */
export const endsSession = (error: AuthError): boolean =>
  isAuthSessionMissingError(error) || (error.code !== undefined && ENDED_SESSION.has(error.code));

const noAnswer = (error: AuthError): NoAnswer => (error.code === 'offline' ? 'offline' : 'failed');

function granted(session: Session): Granted {
  const { user, access_token, refresh_token, expires_in } = session;
  return {
    kind: 'session',
    tokens: {
      userId: user.id,
      accessToken: access_token,
      refreshToken: refresh_token,
      // By the phone's own clock, which it is compared with. The server's `expires_at` is by another.
      expiresAt: Math.floor(Date.now() / 1000) + expires_in,
    },
  };
}

/** What Auth answers a sign-in and a refresh. */
const sessionSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  expires_in: z.number().positive(),
  user: z.object({ id: uuidSchema }),
});

/** The body of an answer; undefined for a page of a proxy, which is no answer of the server. */
export function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * Only a complete session and a 4xx with a JSON object can be Auth's own word. auth-js reads more into
 * the rest: it takes `session_not_found` from a fault and a 200 without a session as the session's end,
 * throws on `null`, and repeats a refresh for 30 seconds on a page, a 502 or no answer. Each of these
 * becomes one answer that it neither repeats nor takes for an end. The empty answer to a sign-out does
 * too, and nobody reads that.
 */
function answeringOnce(send: typeof fetch) {
  const answer = (code: NoAnswer): Response =>
    new Response(JSON.stringify({ error_code: code, msg: code }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  const once = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    try {
      const response = await send(input, {
        ...init,
        // A password or a refresh token goes to Supabase and no other.
        redirect: 'manual',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const { ok, status, headers } = response;
      const text = await response.text();
      const refusal = status >= 400 && status < 500 && status !== 429;
      const expected = ok ? sessionSchema : z.object({});
      if (!(ok || refusal) || !expected.safeParse(parsed(text)).success) return answer('failed');
      return new Response(text, { status, headers });
    } catch {
      return answer('offline');
    }
  };
  // `typeof fetch` also declares Bun's `preconnect`, which a phone does not have.
  return Object.assign(once, { preconnect: send.preconnect });
}

/** Signs in, renews and ends a session at Supabase Auth. It keeps nothing: session.ts owns the session. */
export function createAuth(backend: { url: string; publishableKey: string }, send: typeof fetch = fetch) {
  // One client per call. auth-js keeps the last session in memory and lets a second refresh share the
  // answer of the first, so a shared client could hand one person's session to the next.
  const auth = () =>
    createClient(backend.url, backend.publishableKey, {
      // auth-js also deletes a session it stores on every answer it does not repeat, a 429 included.
      auth: { flowType: 'pkce', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: answeringOnce(send) },
    }).auth;

  return {
    async signIn(email: string, password: string): Promise<SignInResult> {
      const { data, error } = await auth().signInWithPassword({ email, password });
      if (!error) return granted(data.session);
      if (error.code === 'email_not_confirmed') return { kind: 'unconfirmed_email' };
      return { kind: WRONG_CREDENTIALS.has(error.code ?? '') ? 'wrong_credentials' : noAnswer(error) };
    },
    async refresh(refreshToken: string): Promise<RefreshResult> {
      const { data, error } = await auth().refreshSession({ refresh_token: refreshToken });
      if (error) return { kind: endsSession(error) ? 'rejected' : noAnswer(error) };
      return data.session ? granted(data.session) : { kind: 'failed' };
    },
    /** Ends this phone's session on the server too, if it can be reached. */
    async revoke(accessToken: string): Promise<void> {
      await auth().admin.signOut(accessToken, 'local');
    },
  };
}

export type Auth = ReturnType<typeof createAuth>;
