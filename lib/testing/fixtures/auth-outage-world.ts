// A browser's cookies and an Auth service that answers renewals as a test says, for the fixtures that run the
// real @supabase/ssr and auth-js. Only `fetch`, the clock and the public environment are replaced.
import assert from 'node:assert/strict';
import { jest, mock } from 'bun:test';
import { createChunks, stringFromBase64URL, stringToBase64URL } from '@supabase/ssr';

const NOW = Date.UTC(2026, 5, 15, 8);
export const EXPIRED = NOW - 60_000;
export const VALID = NOW + 86_400_000;
export const KEY = 'sb-auth-auth-token';
jest.useFakeTimers({ now: NOW });
console.error = () => undefined;

/** The cookies of one browser; the clients under test write into it as the browser would. */
export const browser = { jar: new Map<string, string>() };
export function store(name: string, value: string, expired: boolean): void {
  if (expired) browser.jar.delete(name);
  else browser.jar.set(name, value);
}
export function storeHeader(cookie: string): void {
  const [pair = '', ...attributes] = cookie.split('; ');
  const split = pair.indexOf('=');
  const expired = attributes.some((part) => /^(max-age=0|expires=thu, 01 jan 1970.*)$/i.test(part));
  store(pair.slice(0, split), decodeURIComponent(pair.slice(split + 1)), expired);
}
export const cookieHeader = () =>
  [...browser.jar].map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join('; ');

mock.module('@/lib/env/public', () => ({
  getSupabaseUrl: () => 'http://auth.internal',
  getSupabasePublishableKey: () => 'publishable',
}));

function session(name: string, expiresAt: number, padding = 0) {
  return {
    access_token: `${name}-access`,
    refresh_token: `${name}-refresh`,
    expires_at: Math.floor(expiresAt / 1000),
    expires_in: 3600,
    token_type: 'bearer',
    user: { id: name, user_metadata: { padding: 'x'.repeat(padding) } },
  };
}
/** Puts a session into the jar as @supabase/ssr stores it, or as `raw` JSON, which it reads too; one with
 * `padding` needs several cookies. */
export function signIn(
  expiresAt: number,
  padding = 0,
  { name = 'old', raw = false } = {},
): Map<string, string> {
  const json = JSON.stringify(session(name, expiresAt, padding));
  const value = raw ? json : `base64-${stringToBase64URL(json)}`;
  browser.jar = new Map([
    ['theme', 'dark'],
    ...createChunks(KEY, value).map((c) => [c.name, c.value] as const),
  ]);
  return new Map(browser.jar);
}
export const sessionCookies = () => [...browser.jar.keys()].filter((name) => name.startsWith(KEY));
export function holdsNewSession(): boolean {
  const value = sessionCookies()
    .map((name) => browser.jar.get(name))
    .join('');
  return stringFromBase64URL(value.slice('base64-'.length)).includes('"new-access"');
}

type Answer = 'no connection' | { status: number; body?: string; version?: string };
/** `renewal` is Auth's answer to a renewal, `other` to a sign-in or a code; `renewals` counts the renewals asked,
 * `logouts` the sign-outs. */
export const auth: { renewal: Answer; other: Answer; renewals: number; logouts: number } = {
  renewal: { status: 500 },
  other: { status: 500 },
  renewals: 0,
  logouts: 0,
};
/** Holds back Auth's answers to renewals until the returned function is called. */
export function holdRenewals(): () => void {
  let release = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = () => void resolve();
  });
  heldRenewals = held;
  return () => {
    heldRenewals = undefined;
    release();
  };
}
let heldRenewals: Promise<void> | undefined;
async function answerRequest(input: RequestInfo | URL): Promise<Response> {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.pathname.startsWith('/rest/v1/')) return Response.json([]);
  if (url.pathname === '/auth/v1/logout') {
    auth.logouts += 1;
    return new Response(null, { status: 204 });
  }
  const renews = url.searchParams.get('grant_type') === 'refresh_token';
  if (renews) {
    auth.renewals += 1;
    await heldRenewals;
  }
  if (!renews)
    assert.match(`${url.pathname}${url.search}`, /^\/auth\/v1\/(token\?grant_type=password|verify)$/);
  const answer = renews ? auth.renewal : auth.other;
  if (answer === 'no connection') throw new TypeError('fetch failed');
  return new Response(answer.body ?? '', {
    status: answer.status,
    headers: { 'x-supabase-api-version': answer.version ?? '2024-01-01' },
  });
}
globalThis.fetch = Object.assign(answerRequest, { preconnect: fetch.preconnect });

/** Runs everything that is ready, then moves the clock by 200 ms. */
async function step(): Promise<void> {
  for (let turn = 0; turn < 20; turn += 1) await new Promise((resolve) => setImmediate(resolve));
  jest.advanceTimersByTime(200);
}
export async function passTime(milliseconds: number): Promise<void> {
  for (let passed = 0; passed < milliseconds; passed += 200) await step();
}
/** Awaits `work` and lets the library's waits between its attempts pass at once. */
export async function settle<T>(work: Promise<T>): Promise<T> {
  let done = false;
  const markDone = () => {
    done = true;
  };
  void work.then(markDone, markDone);
  while (!done) await step();
  return work;
}

const refusal = (code: string) => JSON.stringify({ code, message: 'provider detail' });
export const undecided: Record<string, Answer> = {
  'rate limit': { status: 429, body: refusal('over_request_rate_limit') },
  'server error': { status: 500, body: refusal('unexpected_failure') },
  'server error without JSON': { status: 500, body: '<html>' },
  'gateway refusal without a code': { status: 401, body: '{"message":"Invalid API key"}' },
  'rate limit with a rejection code': { status: 429, body: refusal('validation_failed') },
  'server error with a rejection code': { status: 500, body: refusal('session_not_found') },
  'success with nothing': { status: 200, body: '{}' },
  'success with null': { status: 200, body: 'null' },
  'success with a page': { status: 200, body: '<html>' },
  ...Object.fromEntries(
    ['access_token', 'refresh_token', 'expires_in', 'user'].map((field) => [
      `success without ${field}`,
      { status: 200, body: JSON.stringify({ ...session('new', VALID), [field]: undefined }) },
    ]),
  ),
  ...Object.fromEntries(
    Object.entries({
      'a damaged access token': { access_token: {} },
      'a damaged refresh token': { refresh_token: {} },
      'a lifetime in text': { expires_in: '3600' },
      'a negative lifetime': { expires_in: -1 },
      'a user in text': { user: 'new' },
      'a user in a list': { user: [] },
    }).map(([name, damage]) => [
      `success with ${name}`,
      { status: 200, body: JSON.stringify({ ...session('new', VALID), ...damage }) },
    ]),
  ),
  'gateway outage': { status: 503, body: refusal('unavailable') },
  'no connection': 'no connection',
};
export const rejected: Record<string, Answer> = {
  'unknown token': { status: 400, body: refusal('refresh_token_not_found') },
  'used token': { status: 400, body: refusal('refresh_token_already_used') },
  'damaged token': { status: 400, body: refusal('validation_failed') },
  'ended session': { status: 403, body: refusal('session_not_found') },
  'banned person, older answer': { status: 403, body: '{"error_code":"user_banned"}', version: '' },
  'a code without its version': { status: 400, body: refusal('refresh_token_not_found'), version: '' },
  'two codes, one a rejection': {
    status: 400,
    body: '{"code":"unexpected_failure","error_code":"user_banned"}',
    version: '2023-01-01',
  },
};

const granted = (name: string): Answer => ({ status: 200, body: JSON.stringify(session(name, VALID)) });
/** A renewal that works. */
export const renewed = granted('new');
/** What Auth would give the token of a session that was replaced meanwhile. */
export const lateRenewal = granted('late');
