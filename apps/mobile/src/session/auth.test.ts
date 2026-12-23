import { describe, expect, test } from 'bun:test';
import { createAuth } from './auth';
import { ANNA } from './fixtures';

const backend = { url: 'https://auth.example.test', publishableKey: 'sb_publishable_MadeUp' };
type Sent = { url: string; headers: Headers; redirect: string | undefined };

/** An Auth over one scripted answer per request; the last one repeats. */
function authAnswering(...answers: (() => Response)[]) {
  const sent: Sent[] = [];
  const send: typeof fetch = Object.assign(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      sent.push({ url: String(input), headers: new Headers(init?.headers), redirect: init?.redirect });
      const answer = answers[Math.min(sent.length, answers.length) - 1];
      if (!answer) throw new Error('No answer scripted.');
      return answer();
    },
    { preconnect: () => undefined },
  );
  return { auth: createAuth(backend, send), sent };
}
const json = (status: number, body: unknown) => () =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const elsewhere = (): Response =>
  new Response(null, { status: 307, headers: { Location: 'https://elsewhere.example.test/' } });
const noSignal = (): Response => {
  throw new TypeError('Network request failed');
};
const session = json(200, {
  access_token: 'access',
  refresh_token: 'refresh',
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: 1_800_000_000,
  user: { id: ANNA, email: 'anna@example.test' },
});

describe('Supabase Auth on the phone', () => {
  test('a sign-in returns the tokens, and only a wrong password is called one', async () => {
    const { auth } = authAnswering(session);
    expect(await auth.signIn('anna@example.test', 'x')).toEqual({
      kind: 'session',
      tokens: { userId: ANNA, accessToken: 'access', refreshToken: 'refresh', expiresAt: 1_800_000_000 },
    });
    for (const [answer, kind] of [
      [json(400, { error_code: 'invalid_credentials', msg: '' }), 'wrong_credentials'],
      [json(400, { error_code: 'email_not_confirmed', msg: '' }), 'unconfirmed_email'],
      [json(429, { error_code: 'over_request_rate_limit', msg: '' }), 'failed'],
      [json(503, {}), 'failed'],
      [elsewhere, 'failed'],
      [noSignal, 'offline'],
    ] as const)
      expect((await authAnswering(answer).auth.signIn('anna@example.test', 'x')).kind).toBe(kind);
  });

  test('a refresh asks once and keeps the session on every answer that does not end it', async () => {
    for (const [answer, kind] of [
      [session, 'session'],
      [json(400, { error_code: 'refresh_token_not_found', msg: '' }), 'rejected'],
      [json(403, { error_code: 'session_not_found', msg: '' }), 'rejected'],
      [json(429, { error_code: 'over_request_rate_limit', msg: '' }), 'failed'],
      // A gateway in front of Auth names no code.
      [json(401, { message: 'Invalid API key' }), 'failed'],
      [json(503, {}), 'failed'],
      [elsewhere, 'failed'],
      [noSignal, 'offline'],
    ] as const) {
      const { auth, sent } = authAnswering(answer);
      expect((await auth.refresh('refresh')).kind).toBe(kind);
      // A followed redirect would carry the refresh token to another server.
      expect(sent.map(({ redirect }) => redirect)).toEqual(['manual']);
    }
  });

  test('a sign-out ends only this session, with its own token', async () => {
    const { auth, sent } = authAnswering(() => new Response(null, { status: 204 }));
    await auth.revoke('access');
    expect(sent[0]?.url).toBe(`${backend.url}/auth/v1/logout?scope=local`);
    expect(sent[0]?.headers.get('authorization')).toBe('Bearer access');
  });
});
