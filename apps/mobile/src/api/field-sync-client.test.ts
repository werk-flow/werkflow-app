import { describe, expect, test } from 'bun:test';
import { FIELD_SYNC_OPERATIONS_PATH } from '@werkflow/contracts/operations';
import { FIELD_SYNC_TODAY_PATH } from '@werkflow/contracts/today';
import { z } from '@werkflow/contracts/zod';
import type { Auth, RefreshResult } from '../session/auth';
import {
  ANNA,
  BEN,
  memoryVault,
  ORGANIZATION,
  OTHER_ORGANIZATION,
  scriptedAuth,
  settled,
  todayOf,
  tokensOf,
} from '../session/fixtures';
import { createSession } from '../session/session';
import { createSessionStore } from '../session/session-store';
import { createFieldSyncClient } from './field-sync-client';

type Sent = { url: string; token: string | null; organization: string | null; redirect: string | undefined };
const verdict = (status: number, code: string) =>
  Response.json({ outcome: status === 401 ? 'retry' : 'rejected', code }, { status });
const personOf = (token: string | null): string => (token?.includes('ben') ? BEN : ANNA);

/** A signed-in Anna whose server answers with `answer`; Ben can sign in after her. */
async function annaWith(
  answer: (sent: Sent, count: number) => Response | Promise<Response>,
  answers: Partial<Auth> = {},
) {
  const { phone, vault } = memoryVault();
  const { auth, calls } = scriptedAuth({
    signIn: async (email) => ({
      kind: 'session',
      tokens: email.startsWith('ben') ? tokensOf(BEN, 'ben') : tokensOf(ANNA, 'anna'),
    }),
    ...answers,
  });
  const session = createSession({ store: createSessionStore(vault), auth });
  const sent: Sent[] = [];
  const send: typeof fetch = Object.assign(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      const request = {
        url: String(input),
        token: headers.get('authorization'),
        organization: headers.get('x-werkflow-organization'),
        redirect: init?.redirect,
      };
      sent.push(request);
      return answer(request, sent.length);
    },
    { preconnect: () => undefined },
  );
  const client = createFieldSyncClient({ session, backendUrl: 'https://server.example.test', send });
  await session.signIn('anna@example.test', 'x');
  return { phone, session, client, sent, calls };
}
const day = ({ token }: Sent) => Response.json(todayOf(personOf(token)));
const operation = { path: FIELD_SYNC_OPERATIONS_PATH, method: 'POST', body: '{"operations":[]}' } as const;
const results = z.object({ results: z.array(z.unknown()) });

describe('the way to the server', () => {
  test('the first answer names the organization, and every later request carries it', async () => {
    const { session, client, sent } = await annaWith(day);
    await client.checkAccess();
    expect(session.state()).toEqual({ status: 'signedIn', check: 'confirmed' });
    await client.checkAccess();
    expect(sent.map(({ url, token, organization }) => ({ url, token, organization }))).toEqual([
      {
        url: `https://server.example.test${FIELD_SYNC_TODAY_PATH}`,
        token: 'Bearer access-anna',
        organization: null,
      },
      {
        url: `https://server.example.test${FIELD_SYNC_TODAY_PATH}`,
        token: 'Bearer access-anna',
        organization: ORGANIZATION,
      },
    ]);
  });

  test('a forbidden for the whole request signs out and wipes the phone', async () => {
    const { session, client, phone } = await annaWith(() => verdict(403, 'forbidden'));
    expect(phone.file).not.toBeNull();
    await client.checkAccess();
    expect(session.state()).toEqual({ status: 'signedOut', reason: 'forbidden' });
    await settled();
    expect(phone).toEqual({ key: null, file: null });
  });

  test('a forbidden for one job keeps the session, unless the day is refused too', async () => {
    for (const access of [true, false]) {
      let revoked = false;
      const { session, client } = await annaWith((request) => {
        if (request.url.endsWith(FIELD_SYNC_TODAY_PATH) && !revoked) return day(request);
        return verdict(403, 'forbidden');
      });
      await client.checkAccess();
      revoked = !access;
      const binding = session.binding();
      if (!binding) throw new Error('Nobody is signed in.');
      const answer = await client.request(binding, { path: '/api/field-sync/v1/jobs/1' }, z.unknown());
      expect(answer).toEqual(access ? { kind: 'refused', code: 'forbidden' } : { kind: 'ended' });
      expect(session.state().status).toBe(access ? 'signedIn' : 'signedOut');
    }
  });

  test('a lost membership ends the session although the server falls back to another organization', async () => {
    const { session, client } = await annaWith((_, count) =>
      Response.json(todayOf(ANNA, count === 1 ? ORGANIZATION : OTHER_ORGANIZATION)),
    );
    await client.checkAccess();
    await client.checkAccess();
    expect(session.state()).toEqual({ status: 'signedOut', reason: 'forbidden' });
  });

  test('a 401 refreshes once and asks again; a second one leads to the sign-in screen', async () => {
    const renewing: Partial<Auth> = {
      refresh: async () => ({ kind: 'session', tokens: tokensOf(ANNA, 'anna-new') }),
    };
    const once = await annaWith(
      (request) => (request.token === 'Bearer access-anna' ? verdict(401, 'unauthenticated') : day(request)),
      renewing,
    );
    await once.client.checkAccess();
    expect(once.session.state()).toEqual({ status: 'signedIn', check: 'confirmed' });
    expect(once.sent.map(({ token }) => token)).toEqual(['Bearer access-anna', 'Bearer access-anna-new']);

    const always = await annaWith(() => verdict(401, 'unauthenticated'), renewing);
    await always.client.checkAccess();
    expect(always.session.state()).toEqual({ status: 'signedOut', reason: 'expired' });
    expect(always.sent.length).toBe(2);
    expect(always.calls.filter((call) => call.startsWith('refresh')).length).toBe(1);
  });

  test('no signal, a fault or an answer that is not the server’s keeps the session and says so', async () => {
    const page = (status: number) => new Response('<html>Anmelden</html>', { status });
    for (const [answer, check] of [
      [() => Promise.reject(new TypeError('Network request failed')), 'offline'],
      [() => verdict(503, 'unavailable'), 'failed'],
      [() => page(200), 'failed'],
      [() => page(401), 'failed'],
      [() => page(403), 'failed'],
      [() => page(500), 'failed'],
    ] as const) {
      const { session, client, phone } = await annaWith(answer);
      await client.checkAccess();
      expect(session.state()).toEqual({ status: 'signedIn', check });
      expect(session.binding()?.organizationId).toBeNull();
      expect(phone.file).not.toBeNull();
    }
  });

  test('a redirect to another origin keeps the session, and the token never goes there', async () => {
    const elsewhere: (string | null)[] = [];
    const target = Bun.serve({
      port: 0,
      fetch: (request) => {
        elsewhere.push(request.headers.get('authorization'));
        return Response.json(todayOf(ANNA));
      },
    });
    const server = Bun.serve({ port: 0, fetch: () => Response.redirect(target.url.href, 302) });
    try {
      const { session } = await annaWith(day);
      const client = createFieldSyncClient({ session, backendUrl: server.url.href });
      await client.checkAccess();
      expect(session.state()).toEqual({ status: 'signedIn', check: 'failed' });
      expect(elsewhere).toEqual([]);
    } finally {
      await Promise.all([server.stop(true), target.stop(true)]);
    }
  });

  test('work held for Anna is never sent as Ben: her refresh is held, she signs out, he signs in', async () => {
    const refresh = Promise.withResolvers<RefreshResult>();
    const { session, client, sent } = await annaWith(() => Response.json({ results: [] }), {
      signIn: async (email) => ({
        kind: 'session',
        tokens: email.startsWith('ben') ? tokensOf(BEN, 'ben') : tokensOf(ANNA, 'anna', 10),
      }),
      refresh: () => refresh.promise,
    });
    const binding = session.binding();
    if (!binding) throw new Error('Nobody is signed in.');
    const held = client.request(binding, operation, results);
    session.signOutHere();
    await session.signIn('ben@example.test', 'x');
    refresh.resolve({ kind: 'session', tokens: tokensOf(ANNA, 'anna-new') });
    expect(await held).toEqual({ kind: 'ended' });
    // Work that starts only now is still hers.
    expect(await client.request(binding, operation, results)).toEqual({ kind: 'ended' });
    expect(sent).toEqual([]);
  });

  test('an answer for an ended session never reaches the next person', async () => {
    const answer = Promise.withResolvers<Response>();
    const { session, client } = await annaWith((request) =>
      personOf(request.token) === ANNA ? answer.promise : day(request),
    );
    const late = client.checkAccess();
    const binding = session.binding();
    if (!binding) throw new Error('Nobody is signed in.');
    const read = client.request(binding, operation, results);
    session.signOutHere();
    await session.signIn('ben@example.test', 'x');
    answer.resolve(verdict(403, 'forbidden'));
    await late;
    expect(await read).toEqual({ kind: 'ended' });
    expect(session.state()).toEqual({ status: 'signedIn', check: 'entering' });
    expect(session.binding()?.userId).toBe(BEN);
  });
});
