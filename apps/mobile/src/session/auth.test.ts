import { afterEach, describe, expect, setSystemTime, test } from 'bun:test';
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
const granted = {
  access_token: 'access',
  refresh_token: 'refresh',
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: 1_800_000_000,
  user: { id: ANNA, email: 'anna@example.test' },
};
const session = json(200, granted);
const page = (status: number) => () => new Response('<html>Anmelden</html>', { status });

/** Answers that are not Auth's own word, whatever they claim. */
const NOT_ITS_WORD: [name: string, answer: () => Response][] = [
  ...[307, 429, 500, 502, 503, 504].map((status): [string, () => Response] => [
    `${status} session_not_found`,
    json(status, { error_code: 'session_not_found', msg: '' }),
  ]),
  ...Object.keys(granted)
    .filter((field) => field !== 'token_type' && field !== 'expires_at')
    .map((field): [string, () => Response] => [
      `200 without ${field}`,
      json(200, { ...granted, [field]: undefined }),
    ]),
  ['200 {}', json(200, {})],
  ...[200, 400, 500].flatMap((status): [string, () => Response][] => [
    [`${status} null`, json(status, null)],
    [`${status} page`, page(status)],
  ]),
];

afterEach(() => void setSystemTime());

describe('Supabase Auth on the phone', () => {
  test('the tokens end by the phone’s own clock, whatever end the server names', async () => {
    setSystemTime(new Date('2026-12-23T08:00:00.000Z'));
    const tokens = {
      userId: ANNA,
      accessToken: 'access',
      refreshToken: 'refresh',
      expiresAt: Date.parse('2026-12-23T09:00:00.000Z') / 1000,
    };
    for (const expires_at of [undefined, 1_800_000_000, 1, 'soon']) {
      const { auth } = authAnswering(json(200, { ...granted, expires_at }));
      expect(await auth.signIn('anna@example.test', 'x')).toEqual({ kind: 'session', tokens });
      expect(await auth.refresh('refresh')).toEqual({ kind: 'session', tokens });
    }
  });

  test('only a wrong password is called one', async () => {
    for (const [answer, kind] of [
      [json(400, { error_code: 'invalid_credentials', msg: '' }), 'wrong_credentials'],
      [json(400, { error_code: 'validation_failed', msg: '' }), 'wrong_credentials'],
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
      [json(400, { error_code: 'validation_failed', msg: '' }), 'rejected'],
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

  test('an answer that is not Auth’s own word is a failure after one request, never an end', async () => {
    for (const [name, answer] of NOT_ITS_WORD) {
      const refreshing = authAnswering(answer);
      expect(await refreshing.auth.refresh('refresh'), name).toEqual({ kind: 'failed' });
      expect(refreshing.sent.length, name).toBe(1);
      const signingIn = authAnswering(answer);
      expect(await signingIn.auth.signIn('anna@example.test', 'x'), name).toEqual({ kind: 'failed' });
      expect(signingIn.sent.length, name).toBe(1);
    }
  });

  test('a sign-out ends only this session, with its own token', async () => {
    const { auth, sent } = authAnswering(() => new Response(null, { status: 204 }));
    await auth.revoke('access');
    expect(sent[0]?.url).toBe(`${backend.url}/auth/v1/logout?scope=local`);
    expect(sent[0]?.headers.get('authorization')).toBe('Bearer access');
  });
});
