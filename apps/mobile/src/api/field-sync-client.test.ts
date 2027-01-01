import { describe, expect, test } from 'bun:test';
import { APP_HEADERS } from '@werkflow/contracts/app-headers';
import { FIELD_SYNC_ME_PATH } from '@werkflow/contracts/me';
import { FIELD_SYNC_OPERATIONS_PATH } from '@werkflow/contracts/operations';
import { UPDATE_REQUIRED } from '@werkflow/contracts/outcomes';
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
  signedOut,
  THIS_APP,
  meOf,
  tokensOf,
} from '../session/fixtures';
import { createSession, type Binding } from '../session/session';
import { createSessionStore } from '../session/session-store';
import { createFieldSyncClient } from './field-sync-client';

type Sent = {
  signal: AbortSignal | null | undefined;
  url: string;
  token: string | null;
  organization: string | null;
  /** How the app named itself. */
  app: (string | null)[];
  redirect: string | undefined;
};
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
  const store = createSessionStore(vault);
  const session = createSession({ store, auth });
  const sent: Sent[] = [];
  const send: typeof fetch = Object.assign(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      const request = {
        url: String(input),
        token: headers.get('authorization'),
        organization: headers.get('x-werkflow-organization'),
        app: Object.values(APP_HEADERS).map((name) => headers.get(name)),
        redirect: init?.redirect,
        signal: init?.signal,
      };
      sent.push(request);
      return answer(request, sent.length);
    },
    { preconnect: () => undefined },
  );
  const heard = { offline: 0, answers: 0 };
  const client = createFieldSyncClient({
    session,
    app: THIS_APP,
    backendUrl: 'https://server.example.test',
    send,
    onOffline: () => (heard.offline += 1),
    onAnswer: () => (heard.answers += 1),
  });
  await session.signIn('anna@example.test', 'x');
  /** The app after a restart of the same phone. */
  const restarted = async () => {
    await settled();
    const again = createSession({ store, auth });
    await again.restore();
    return {
      session: again,
      client: createFieldSyncClient({
        session: again,
        app: THIS_APP,
        backendUrl: 'https://server.example.test',
        send,
      }),
    };
  };
  return { phone, session, client, sent, calls, send, restarted, heard };
}
const me = ({ token }: Sent) => Response.json(meOf(personOf(token)));
const BOTH = [ORGANIZATION, OTHER_ORGANIZATION];
function bindingOf({ binding }: { binding: () => Binding | null }): Binding {
  const live = binding();
  if (!live) throw new Error('Nobody is signed in.');
  return live;
}
const operation = { path: FIELD_SYNC_OPERATIONS_PATH, method: 'POST', body: '{"operations":[]}' } as const;
const results = z.object({ results: z.array(z.unknown()) });

describe('the way to the server', () => {
  test('the first answer names the organization, and every later request carries it', async () => {
    const { session, client, sent } = await annaWith(me);
    await client.checkAccess();
    expect(session.state()).toEqual({ status: 'signedIn', check: 'confirmed' });
    await client.checkAccess();
    expect(sent.map(({ url, token, organization }) => ({ url, token, organization }))).toEqual([
      {
        url: `https://server.example.test${FIELD_SYNC_ME_PATH}`,
        token: 'Bearer access-anna',
        organization: null,
      },
      {
        url: `https://server.example.test${FIELD_SYNC_ME_PATH}`,
        token: 'Bearer access-anna',
        organization: ORGANIZATION,
      },
    ]);
  });

  test('a forbidden for the whole request signs out and wipes the phone', async () => {
    const { session, client, phone } = await annaWith(() => verdict(403, 'forbidden'));
    expect(phone.file).not.toBeNull();
    await client.checkAccess();
    expect(session.state()).toEqual(signedOut('no_membership'));
    await settled();
    expect(phone).toEqual({ key: null, file: null, mark: true });
  });

  test('a forbidden for one job keeps the session, unless the person is refused too', async () => {
    for (const access of [true, false]) {
      let revoked = false;
      const { session, client } = await annaWith((request) => {
        if (request.url.endsWith(FIELD_SYNC_ME_PATH) && !revoked) return me(request);
        return verdict(403, 'forbidden');
      });
      await client.checkAccess();
      revoked = !access;
      const binding = bindingOf(session);
      const answer = await client.request(binding, { path: '/api/field-sync/v1/jobs/1' }, z.unknown());
      expect(answer).toEqual(
        access
          ? { kind: 'refused', status: 403, verdict: { outcome: 'rejected', code: 'forbidden' } }
          : { kind: 'ended' },
      );
      expect(session.state().status).toBe(access ? 'signedIn' : 'signedOut');
    }
  });

  test('a lost membership ends the session although the server falls back to another organization', async () => {
    const { session, client } = await annaWith((_, count) =>
      Response.json(meOf(ANNA, count === 1 ? ORGANIZATION : OTHER_ORGANIZATION)),
    );
    await client.checkAccess();
    await client.checkAccess();
    expect(session.state()).toEqual(signedOut('forbidden'));
  });

  test('a restart remembers the organization, so a membership lost meanwhile ends the session', async () => {
    let organization = ORGANIZATION;
    const { client, sent, restarted } = await annaWith(() => Response.json(meOf(ANNA, organization)));
    await client.checkAccess();
    organization = OTHER_ORGANIZATION;
    const next = await restarted();
    expect(next.session.binding()?.organizationId).toBe(ORGANIZATION);
    await next.client.checkAccess();
    expect(sent.at(-1)?.organization).toBe(ORGANIZATION);
    expect(next.session.state()).toEqual(signedOut('forbidden'));
  });

  test('two checks at once are one request, and the next refusal still ends the session', async () => {
    const first = Promise.withResolvers<Response>();
    const { session, client, sent } = await annaWith((_, count) =>
      count === 1 ? first.promise : verdict(403, 'forbidden'),
    );
    const both = [client.checkAccess(), client.checkAccess()];
    await settled();
    first.resolve(Response.json(meOf(ANNA)));
    await Promise.all(both);
    expect(sent.length).toBe(1);
    expect(session.state()).toEqual({ status: 'signedIn', check: 'confirmed' });
    await client.checkAccess();
    expect(session.state()).toEqual(signedOut('no_membership'));
  });

  test('an answer about another person confirms nothing', async () => {
    const { session, client } = await annaWith(() => Response.json(meOf(BEN)));
    await client.checkAccess();
    expect(session.state()).toEqual({ status: 'signedIn', check: 'failed' });
    expect(session.binding()?.organizationId).toBeNull();
  });

  test('a check the person left shows nothing, waits for the return and asks again', async () => {
    const unanswered: ((first: PromiseWithResolvers<Response>) => void)[] = [
      // The phone cuts the connection.
      (first) => first.reject(new TypeError('Network connection was lost')),
      // The token has ended, and nothing is renewed in the background.
      (first) => first.resolve(verdict(401, 'unauthenticated')),
    ];
    for (const stop of unanswered) {
      const first = Promise.withResolvers<Response>();
      const phone = await annaWith((request, count) => (count === 1 ? first.promise : me(request)));
      const { session, client } = await phone.restarted();
      const shown = new Set<string>();
      session.subscribe(() => shown.add(JSON.stringify(session.state())));
      const left = client.checkAccess();
      await settled();
      session.setForeground(false);
      stop(first);
      await settled();
      expect(shown.size).toBe(0);
      session.setForeground(true);
      await Promise.all([left, client.checkAccess()]);
      expect([...shown]).toEqual(
        ['restored', 'confirmed'].map((check) => JSON.stringify({ status: 'signedIn', check })),
      );
      expect(phone.sent.length).toBe(2);
    }
  });

  test('an answer from before the person left is no answer for the return', async () => {
    const early = Promise.withResolvers<Response>();
    const { session, client, sent } = await annaWith((_, count) =>
      count === 1 ? early.promise : verdict(403, 'forbidden'),
    );
    const left = client.checkAccess();
    await settled();
    session.setForeground(false);
    // Her access ends after this answer and before she returns.
    early.resolve(Response.json(meOf(ANNA)));
    await settled();
    expect(session.state()).toEqual({ status: 'signedIn', check: 'entering' });
    session.setForeground(true);
    await Promise.all([left, client.checkAccess()]);
    expect(sent.length).toBe(2);
    expect(session.state()).toEqual(signedOut('no_membership'));
  });

  test('a sign-out ends a check that waits for the return', async () => {
    const { session, client, sent } = await annaWith(me);
    session.setForeground(false);
    const waiting = client.checkAccess();
    await settled();
    session.signOutHere();
    await waiting;
    session.setForeground(true);
    await settled();
    expect(sent).toEqual([]);
    expect(session.state()).toEqual(signedOut());
  });

  test('a sign-out after the token was handed out still stops the request, the repeated one too', async () => {
    for (const last of [1, 2]) {
      const { session, send, sent } = await annaWith(() => verdict(401, 'unauthenticated'), {
        refresh: async () => ({ kind: 'session', tokens: tokensOf(ANNA, 'anna-new') }),
      });
      let handedOut = 0;
      const client = createFieldSyncClient({
        session: {
          ...session,
          accessToken: async (...asked) => {
            const access = await session.accessToken(...asked);
            handedOut += 1;
            if (handedOut === last) session.signOutHere();
            return access;
          },
        },
        app: THIS_APP,
        backendUrl: 'https://server.example.test',
        send,
      });
      const binding = bindingOf(session);
      expect(await client.request(binding, operation, results)).toEqual({ kind: 'ended' });
      expect(sent.length).toBe(last - 1);
    }
  });

  test('a path can only be one of the API', () => {
    type Path = Parameters<ReturnType<typeof createFieldSyncClient>['request']>[1]['path'];
    const inside: Path = '/api/field-sync/v1/jobs/1';
    // @ts-expect-error A path with two slashes names another server, which would get the token.
    const outside: Path = '//elsewhere.example.test/api/field-sync/v1/today';
    expect(new URL(inside, 'https://server.example.test').host).toBe('server.example.test');
    expect(new URL(outside, 'https://server.example.test').host).toBe('elsewhere.example.test');
  });

  test('a 401 refreshes once and asks again; a second one leads to the sign-in screen', async () => {
    const renewing: Partial<Auth> = {
      refresh: async () => ({ kind: 'session', tokens: tokensOf(ANNA, 'anna-new') }),
    };
    const once = await annaWith(
      (request) => (request.token === 'Bearer access-anna' ? verdict(401, 'unauthenticated') : me(request)),
      renewing,
    );
    await once.client.checkAccess();
    expect(once.session.state()).toEqual({ status: 'signedIn', check: 'confirmed' });
    expect(once.sent.map(({ token }) => token)).toEqual(['Bearer access-anna', 'Bearer access-anna-new']);

    const always = await annaWith(() => verdict(401, 'unauthenticated'), renewing);
    await always.client.checkAccess();
    expect(always.session.state()).toEqual(signedOut('expired'));
    expect(always.sent.length).toBe(2);
    expect(always.calls.filter((call) => call.startsWith('refresh')).length).toBe(1);
  });

  test('a token that cannot be renewed without signal counts as no signal too', async () => {
    const { client, sent, heard } = await annaWith(me, {
      signIn: async () => ({ kind: 'session', tokens: tokensOf(ANNA, 'anna', 0) }),
      refresh: async () => ({ kind: 'offline' }),
    });
    await client.checkAccess();
    expect([sent.length, heard.offline]).toEqual([0, 1]);

    const refused = await annaWith(() => verdict(401, 'unauthenticated'), {
      refresh: async () => ({ kind: 'offline' }),
    });
    await refused.client.checkAccess();
    expect([refused.sent.length, refused.heard.offline]).toEqual([1, 1]);
  });

  test('a request that waits for the open app does not count as no signal, one that finds no server does', async () => {
    let fails = false;
    const { session, client, sent, heard } = await annaWith((request) => {
      if (fails) throw new TypeError('Network request failed');
      return me(request);
    });
    await client.checkAccess();
    const binding = session.binding();
    if (!binding) throw new Error('No session.');
    const ask = () =>
      client.request(binding, { path: '/api/field-sync/v1/operations', onlyOpen: true }, z.unknown());
    session.setForeground(false);
    expect(await ask()).toEqual({ kind: 'offline' });
    expect([sent.length, heard.offline]).toEqual([1, 0]);

    session.setForeground(true);
    fails = true;
    expect(await ask()).toEqual({ kind: 'offline' });
    expect([sent.length, heard.offline]).toEqual([2, 1]);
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
      // Half a verdict is not the contract's.
      [() => Response.json({ code: 'forbidden' }, { status: 403 }), 'failed'],
      [() => Response.json({ outcome: 'retry', code: 'forbidden' }, { status: 403 }), 'failed'],
      [() => Response.json({ code: 'unauthenticated' }, { status: 401 }), 'failed'],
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
        return Response.json(meOf(ANNA));
      },
    });
    const server = Bun.serve({ port: 0, fetch: () => Response.redirect(target.url.href, 302) });
    try {
      const { session } = await annaWith(me);
      const client = createFieldSyncClient({ session, app: THIS_APP, backendUrl: server.url.href });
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
    const binding = bindingOf(session);
    const held = client.request(binding, operation, results);
    session.signOutHere();
    await session.signIn('ben@example.test', 'x');
    refresh.resolve({ kind: 'session', tokens: tokensOf(ANNA, 'anna-new') });
    expect(await held).toEqual({ kind: 'ended' });
    // Work that starts only now is still hers.
    expect(await client.request(binding, operation, results)).toEqual({ kind: 'ended' });
    expect(sent).toEqual([]);
  });

  test('a late response cannot set the new session’s phone clock', async () => {
    const late = Promise.withResolvers<Response>();
    const { session, client, heard } = await annaWith(() => late.promise);
    const request = client.request(bindingOf(session), operation, results);
    await settled();
    late.resolve(Response.json({ results: [] }));
    session.signOutHere();
    expect(await request).toEqual({ kind: 'ended' });
    expect(heard.answers).toBe(0);
  });

  test('an offline renewal cannot mark the phone offline after sign-out', async () => {
    const { session, client, heard } = await annaWith(me);
    const access = Promise.withResolvers<{ kind: 'offline' }>();
    session.accessToken = () => access.promise;
    const request = client.request(bindingOf(session), operation, results);
    access.resolve({ kind: 'offline' });
    session.signOutHere();
    await request;
    expect(heard.offline).toBe(0);
  });

  test('a handover stops what is running, and work held for Anna never goes out as Ben', async () => {
    const never = Promise.withResolvers<Response>();
    const { session, client, sent } = await annaWith((request) =>
      request.url.endsWith(FIELD_SYNC_OPERATIONS_PATH) ? never.promise : me(request),
    );
    await client.checkAccess();
    const hers = bindingOf(session);
    void client.request(hers, operation, results);
    await settled();
    expect(sent.at(-1)?.signal?.aborted).toBe(false);
    session.signOutHere();
    // Before the sign-in screen can take the next person, not some time after.
    expect(sent.at(-1)?.signal?.aborted).toBe(true);
    await session.signIn('ben@example.test', 'x');
    await client.checkAccess();
    const before = sent.length;
    // Released only now, while Ben is signed in and has signal.
    expect(await client.request(hers, operation, results)).toEqual({ kind: 'ended' });
    expect(sent.length).toBe(before);
    expect(session.me()?.userId).toBe(BEN);
  });

  test('an answer for an ended session never reaches the next person', async () => {
    const gate = Promise.withResolvers<void>();
    const refusals: Response[] = [];
    const { session, client, sent } = await annaWith(async (request) => {
      if (personOf(request.token) !== ANNA) return me(request);
      await gate.promise;
      // One of its own for each request: a body can be read only once.
      const refusal = verdict(403, 'forbidden');
      refusals.push(refusal);
      return refusal;
    });
    const late = client.checkAccess();
    const binding = bindingOf(session);
    const read = client.request(binding, operation, results);
    await settled();
    expect(sent.length).toBe(2);
    session.signOutHere();
    await session.signIn('ben@example.test', 'x');
    gate.resolve();
    await late;
    expect(await read).toEqual({ kind: 'ended' });
    expect(refusals.map(({ bodyUsed }) => bodyUsed)).toEqual([true, true]);
    expect(session.state()).toEqual({ status: 'signedIn', check: 'entering' });
    expect(session.binding()?.userId).toBe(BEN);
  });
});

/** The server of someone in both organizations: the header selects among the ones they are still in. */
const inOrganizations =
  (current: () => string[]) =>
  ({ token, organization }: Sent) => {
    const [first = ''] = current();
    const selected = organization && current().includes(organization) ? organization : first;
    return Response.json(meOf(personOf(token), selected));
  };

describe('the choice of an organization', () => {
  test('it moves the session, outlives a restart and is asked for by every later request', async () => {
    const { session, client, sent, calls, restarted } = await annaWith(inOrganizations(() => BOTH));
    await client.checkAccess();
    expect(session.binding()?.organizationId).toBe(ORGANIZATION);
    expect(await client.chooseOrganization(OTHER_ORGANIZATION)).toBe('chosen');
    expect(session.me()).toEqual(meOf(ANNA, OTHER_ORGANIZATION));
    // Nobody signed in or out for it.
    expect(calls).toEqual(['sign in anna@example.test']);
    const next = await restarted();
    // Before the server answers, so also without signal.
    expect(next.session.me()).toEqual(meOf(ANNA, OTHER_ORGANIZATION));
    await next.client.checkAccess();
    expect(sent.at(-1)?.organization).toBe(OTHER_ORGANIZATION);
    expect(next.session.state()).toEqual({ status: 'signedIn', check: 'confirmed' });
  });

  test('what was asked for the old organization is stopped, never shown and never sent under the new one', async () => {
    const late = Promise.withResolvers<Response>();
    const refresh = Promise.withResolvers<RefreshResult>();
    const answer = inOrganizations(() => BOTH);
    const { session, client, sent } = await annaWith(
      (request) => (request.url.endsWith(FIELD_SYNC_OPERATIONS_PATH) ? late.promise : answer(request)),
      { refresh: () => refresh.promise },
    );
    await client.checkAccess();
    const old = bindingOf(session);
    const running = client.request(old, operation, results);
    await settled();
    const [operationSent] = sent.filter(({ url }) => url.endsWith(FIELD_SYNC_OPERATIONS_PATH));
    // This one waits for a renewed token while the choice is made.
    const held = session.accessToken(old, 'access-anna');
    await client.chooseOrganization(OTHER_ORGANIZATION);
    expect(operationSent?.signal?.aborted).toBe(true);
    late.resolve(Response.json({ results: [] }));
    refresh.resolve({ kind: 'session', tokens: tokensOf(ANNA, 'anna-new') });
    expect(await running).toEqual({ kind: 'ended' });
    expect(await held).toEqual({ kind: 'ended' });
    const before = sent.length;
    expect(await client.request(old, operation, results)).toEqual({ kind: 'ended' });
    // Also not after the way back: the first stay in the organization is over.
    await client.chooseOrganization(ORGANIZATION);
    expect(await client.request(old, operation, results)).toEqual({ kind: 'ended' });
    expect(sent.slice(before).map(({ url }) => new URL(url).pathname)).toEqual([FIELD_SYNC_ME_PATH]);
    // The renewed token belongs to the session, not to the organization.
    expect(sent.at(-1)?.token).toBe('Bearer access-anna-new');
  });

  test('without the server’s yes the person stays where they are', async () => {
    const otherPerson = () => Response.json(meOf(BEN, OTHER_ORGANIZATION));
    for (const [answer, result] of [
      [() => Promise.reject(new TypeError('Network request failed')), 'offline'],
      [() => verdict(503, 'unavailable'), 'failed'],
      [otherPerson, 'failed'],
      // The membership has ended, so the server falls back to the first organization.
      [inOrganizations(() => [ORGANIZATION]), 'failed'],
    ] as const) {
      const { session, client } = await annaWith((request, count) =>
        count === 2 ? answer(request) : me(request),
      );
      await client.checkAccess();
      const before = session.binding();
      expect(await client.chooseOrganization(OTHER_ORGANIZATION)).toBe(result);
      await client.checkAccess();
      expect(session.binding()).toEqual(before);
      expect(session.state()).toEqual({ status: 'signedIn', check: 'confirmed' });
    }
  });

  test('a choice of an organization the person has left asks for the current list', async () => {
    let left = false;
    const { session, client } = await annaWith(({ token }) => {
      const { memberships, ...rest } = meOf(personOf(token));
      return Response.json({ ...rest, memberships: left ? memberships.slice(0, 1) : memberships });
    });
    await client.checkAccess();
    left = true;
    expect(await client.chooseOrganization(OTHER_ORGANIZATION)).toBe('failed');
    await settled();
    expect(session.me()?.memberships.length).toBe(1);
  });

  /** An answer with exactly these memberships; the first is the one the server falls back to. */
  const listing = (ids: readonly string[], asked?: string | null) => {
    const [first = ''] = ids;
    const memberships = ids.map((organizationId) => ({ organizationId, name: 'Betrieb', role: 'employee' }));
    const organizationId = asked && ids.includes(asked) ? asked : first;
    return Response.json({ ...meOf(ANNA, organizationId), memberships });
  };
  const THIRD = '30000000-0000-4000-8000-000000000003';

  test('the list of a refused choice counts at once, whichever organization the server names', async () => {
    for (const [left, state] of [
      [[THIRD, ORGANIZATION], { status: 'signedIn', check: 'confirmed' }],
      [[THIRD], signedOut('forbidden')],
    ] as const) {
      const { session, client, sent } = await annaWith(({ organization }, count) =>
        listing(count === 1 ? [ORGANIZATION, OTHER_ORGANIZATION, THIRD] : left, organization),
      );
      await client.checkAccess();
      expect(await client.chooseOrganization(OTHER_ORGANIZATION)).toBe('failed');
      expect(session.state()).toEqual(state);
      expect(session.me()?.organizationId).toBe(state.status === 'signedIn' ? ORGANIZATION : undefined);
      expect(session.me()?.memberships.map((one) => one.organizationId)).toEqual(
        state.status === 'signedIn' ? [...left] : undefined,
      );
      expect(sent.length).toBe(2);
    }
  });

  test('a refused choice from before a newer list takes nothing away', async () => {
    const held = Promise.withResolvers<Response>();
    const all = [ORGANIZATION, OTHER_ORGANIZATION, THIRD];
    const { session, client } = await annaWith(({ organization }, count) =>
      count === 2 ? held.promise : listing(count === 1 ? BOTH : all, organization),
    );
    await client.checkAccess();
    const choice = client.chooseOrganization(OTHER_ORGANIZATION);
    await settled();
    await client.checkAccess();
    held.resolve(listing([ORGANIZATION]));
    expect(await choice).toBe('chosen');
    expect(session.me()?.memberships).toHaveLength(3);
  });

  const noMembership = () => Response.json({ outcome: 'rejected', code: 'forbidden' }, { status: 403 });

  test.each([
    ['a refusal', () => listing([ORGANIZATION])],
    ['a yes', () => listing([OTHER_ORGANIZATION])],
    ['no membership at all', noMembership],
  ])('%s from before a newer confirmation of the same list is asked for again', async (_, late) => {
    const held = Promise.withResolvers<Response>();
    const { session, client, sent } = await annaWith(({ organization }, count) =>
      count === 2 ? held.promise : listing(BOTH, organization),
    );
    await client.checkAccess();
    const choice = client.chooseOrganization(OTHER_ORGANIZATION);
    await settled();
    await client.checkAccess();
    held.resolve(late());
    expect(await choice).toBe('chosen');
    expect(session.me()?.memberships).toHaveLength(2);
    expect(sent).toHaveLength(4);
  });

  test.each(['check', 'choice'] as const)(
    'a %s from before a newer refusal of the app voids no newer answer about who she is',
    async (older) => {
      const first = Promise.withResolvers<Response>();
      const second = Promise.withResolvers<Response>();
      const { session, client, sent } = await annaWith(({ url, organization }, count) => {
        if (url.endsWith(FIELD_SYNC_OPERATIONS_PATH)) return tooOld();
        if (count === 2) return first.promise;
        if (count === 4) return second.promise;
        if (count > 4) throw new Error('no connection');
        return listing(BOTH, organization);
      });
      await client.checkAccess();
      const ask = (what: 'check' | 'choice') =>
        what === 'check' ? client.checkAccess() : client.chooseOrganization(OTHER_ORGANIZATION);
      const late = ask(older);
      await settled();
      await client.request(bindingOf(session), operation, z.unknown());
      const newer = ask(older === 'check' ? 'choice' : 'check');
      await settled();
      first.resolve(listing(BOTH, older === 'check' ? ORGANIZATION : OTHER_ORGANIZATION));
      await late;
      expect(session.state()).toEqual({ status: 'signedIn', check: 'outdated' });
      second.resolve(listing([OTHER_ORGANIZATION]));
      await newer;
      expect(sent).toHaveLength(4);
      if (older === 'choice') expect(session.state()).toEqual(signedOut('forbidden'));
      else expect(session.me()?.memberships).toHaveLength(1);
    },
  );

  test.each([
    ['a choice', 'choice', () => listing([ORGANIZATION]), { status: 'signedIn', check: 'confirmed' }],
    ['a check', 'check', () => listing([ORGANIZATION]), { status: 'signedIn', check: 'confirmed' }],
    ['a choice without any membership', 'choice', noMembership, signedOut('no_membership')],
  ] as const)(
    'the answer to %s repeated with a renewed token counts when a confirmation came before it',
    async (_, older, last, state) => {
      const renewal = Promise.withResolvers<RefreshResult>();
      const { session, client, sent } = await annaWith(
        (_sent, count) => {
          if (count === 2) return verdict(401, 'unauthenticated');
          if (count === 4) return last();
          if (count > 4) throw new Error('no connection');
          return listing([ORGANIZATION, THIRD]);
        },
        { refresh: () => renewal.promise },
      );
      await client.checkAccess();
      const ask = (what: 'check' | 'choice') =>
        what === 'check' ? client.checkAccess() : client.chooseOrganization(OTHER_ORGANIZATION);
      const late = ask(older);
      await settled();
      await ask(older === 'check' ? 'choice' : 'check');
      expect(session.me()?.memberships).toHaveLength(2);
      renewal.resolve({ kind: 'session', tokens: tokensOf(ANNA, 'anna-new') });
      await late;
      expect(sent).toHaveLength(4);
      expect(session.state()).toEqual(state);
      expect(session.me()?.memberships.length).toBe(state.status === 'signedIn' ? 1 : undefined);
    },
  );

  test('a list from before a newer refusal of the app ends nothing', async () => {
    const held = Promise.withResolvers<Response>();
    const { session, client } = await annaWith(({ url }, count) => {
      if (url.endsWith(FIELD_SYNC_OPERATIONS_PATH)) return tooOld();
      return count === 2 ? held.promise : listing(BOTH);
    });
    await client.checkAccess();
    const choice = client.chooseOrganization(OTHER_ORGANIZATION);
    await settled();
    await client.request(bindingOf(session), operation, z.unknown());
    held.resolve(listing([OTHER_ORGANIZATION]));
    expect(await choice).toBe('failed');
    expect(session.state()).toEqual({ status: 'signedIn', check: 'outdated' });
    expect(session.me()?.memberships).toHaveLength(2);
  });

  test('a check from before the list of a refused choice ends nothing', async () => {
    const held = Promise.withResolvers<Response>();
    const { session, client } = await annaWith(({ organization }, count) => {
      if (count === 2) return held.promise;
      return listing(count === 1 ? BOTH : [ORGANIZATION], organization);
    });
    await client.checkAccess();
    const check = client.checkAccess();
    await settled();
    expect(await client.chooseOrganization(OTHER_ORGANIZATION)).toBe('failed');
    held.resolve(listing([OTHER_ORGANIZATION]));
    await check;
    expect(session.state()).toEqual({ status: 'signedIn', check: 'confirmed' });
    expect(session.me()?.organizationId).toBe(ORGANIZATION);
  });

  test('the list counts although the person stays at the final count', async () => {
    const { session, client } = await annaWith(({ organization }, count) =>
      listing(count === 1 ? [...BOTH, THIRD] : BOTH, organization),
    );
    await client.checkAccess();
    const stays = async (leave: (recheck: () => Promise<boolean>) => void) => {
      leave(async () => false);
      return true;
    };
    expect(await client.chooseOrganization(OTHER_ORGANIZATION, stays)).toBe('replaced');
    expect(session.me()?.organizationId).toBe(ORGANIZATION);
    expect(session.me()?.memberships).toHaveLength(2);
  });

  test.each([
    ['confirms what is left', BOTH, { status: 'signedIn', check: 'confirmed' }],
    ['ends a session whose organization is gone', [OTHER_ORGANIZATION], signedOut('forbidden')],
  ] as const)('the list of a choice that a newer tap replaced %s', async (_, left, state) => {
    const held = Promise.withResolvers<Response>();
    const { session, client } = await annaWith(({ organization }, count) =>
      count === 2 ? held.promise : listing([...BOTH, THIRD], organization),
    );
    await client.checkAccess();
    const choice = client.chooseOrganization(OTHER_ORGANIZATION);
    await settled();
    expect(await client.chooseOrganization(ORGANIZATION)).toBe('chosen');
    held.resolve(listing(left, OTHER_ORGANIZATION));
    expect(await choice).toBe('replaced');
    expect(session.state()).toEqual(state);
    expect(session.me()?.memberships.length).toBe(state.status === 'signedIn' ? 2 : undefined);
  });

  test('only a choice changes the organization: a lost membership still ends the session', async () => {
    let current = BOTH;
    const { session, client } = await annaWith(inOrganizations(() => current));
    await client.checkAccess();
    await client.chooseOrganization(OTHER_ORGANIZATION);
    current = [ORGANIZATION];
    await client.checkAccess();
    expect(session.state()).toEqual(signedOut('forbidden'));
  });

  test('an answer from before the person left the app chooses nothing: the return asks again', async () => {
    const noSignal = () => Promise.reject(new TypeError('Network request failed'));
    for (const [after, result, state] of [
      [() => verdict(403, 'forbidden'), 'failed', signedOut('no_membership')],
      [noSignal, 'offline', { status: 'signedIn', check: 'confirmed' }],
    ] as const) {
      const held = Promise.withResolvers<Response>();
      const { session, client, sent } = await annaWith((request, count) =>
        count === 2 ? held.promise : count > 2 ? after() : me(request),
      );
      await client.checkAccess();
      const choice = client.chooseOrganization(OTHER_ORGANIZATION);
      await settled();
      session.setForeground(false);
      // Her access to the other organization ends after this answer and before she returns.
      held.resolve(Response.json(meOf(ANNA, OTHER_ORGANIZATION)));
      await settled();
      expect(session.binding()?.organizationId).toBe(ORGANIZATION);
      session.setForeground(true);
      expect(await choice).toBe(result);
      expect(sent.length).toBe(3);
      expect(session.state()).toEqual(state);
      expect(session.me()?.organizationId).not.toBe(OTHER_ORGANIZATION);
    }
  });

  test.each([
    ['no membership is left asks once more', 'forbidden', 4, signedOut('no_membership')],
    ['this app is too old asks nothing', 'outdated', 3, { status: 'signedIn', check: 'outdated' }],
  ] as const)(
    'a replaced choice that hears after a confirmation that %s',
    async (_, answer, requests, state) => {
      const held = Promise.withResolvers<Response>();
      const { session, client, sent } = await annaWith((request, count) => {
        if (count === 2) return held.promise;
        return count === 4 ? verdict(403, 'forbidden') : me(request);
      });
      await client.checkAccess();
      const choice = client.chooseOrganization(OTHER_ORGANIZATION);
      await settled();
      await client.checkAccess();
      expect(await client.chooseOrganization(ORGANIZATION)).toBe('chosen');
      held.resolve(answer === 'forbidden' ? verdict(403, answer) : tooOld());
      expect(await choice).toBe('replaced');
      await settled();
      expect(sent).toHaveLength(requests);
      expect(session.state()).toEqual(state);
    },
  );

  test.each(['before the return', 'in the background', 'after the return'])(
    'a choice repeated %s with a new token can move the session only in the visit that sent it',
    async (when) => {
      const renewal = Promise.withResolvers<RefreshResult>();
      const repeated = Promise.withResolvers<Response>();
      const { session, client, sent } = await annaWith(
        (request, count) => {
          if (count === 1) return me(request);
          if (count === 2) return verdict(401, 'unauthenticated');
          if (count === 3) return repeated.promise;
          throw new Error('no connection');
        },
        { refresh: () => renewal.promise },
      );
      await client.checkAccess();
      const choice = client.chooseOrganization(OTHER_ORGANIZATION);
      await settled();
      if (when !== 'before the return') session.setForeground(false);
      if (when === 'after the return') session.setForeground(true);
      renewal.resolve({ kind: 'session', tokens: tokensOf(ANNA, 'anna-new') });
      await settled();
      expect(sent[2]?.token).toBe('Bearer access-anna-new');
      if (when === 'before the return') session.setForeground(false);
      session.setForeground(true);
      repeated.resolve(listing(BOTH, OTHER_ORGANIZATION));
      const current = when === 'after the return';
      expect(await choice).toBe(current ? 'chosen' : 'offline');
      expect(session.binding()?.organizationId).toBe(current ? OTHER_ORGANIZATION : ORGANIZATION);
      expect(sent).toHaveLength(current ? 3 : 4);
    },
  );

  test('the app closed right after a tap or a check: the answer waits for the return', async () => {
    for (const act of ['choice', 'check'] as const) {
      const { session, client, sent } = await annaWith((request, count) =>
        count > 2
          ? Promise.reject(new TypeError('Network request failed'))
          : inOrganizations(() => BOTH)(request),
      );
      await client.checkAccess();
      const done = act === 'choice' ? client.chooseOrganization(OTHER_ORGANIZATION) : client.checkAccess();
      session.setForeground(false);
      await settled();
      expect(session.binding()?.organizationId).toBe(ORGANIZATION);
      session.setForeground(true);
      await done;
      expect(sent.length).toBe(3);
      expect(session.binding()?.organizationId).toBe(ORGANIZATION);
      expect(session.state()).toEqual({
        status: 'signedIn',
        check: act === 'choice' ? 'confirmed' : 'offline',
      });
    }
  });

  for (const timing of ['before', 'after'] as const)
    test(`an earlier answer ${timing} the person cancels a newer choice cannot move the session`, async () => {
      const held = Promise.withResolvers<Response>();
      const third = '30000000-0000-4000-8000-000000000003';
      const me = meOf(ANNA);
      me.memberships.push({ organizationId: third, name: 'Sanitär Muster', role: 'employee' });
      const { session, client, sent } = await annaWith((_, count) =>
        count === 2 ? held.promise : Response.json(me),
      );
      await client.checkAccess();
      const earlier = client.chooseOrganization(OTHER_ORGANIZATION);
      await settled();
      expect(sent).toHaveLength(2);
      const cancel = Promise.withResolvers<boolean>();
      const newer = client.chooseOrganization(third, () => cancel.promise);
      await settled();
      // The question for the third organization is still open. No request should have gone out for it.
      expect(sent).toHaveLength(2);
      const answer = async () => {
        held.resolve(Response.json({ ...me, organizationId: OTHER_ORGANIZATION }));
        expect(await earlier).toBe('replaced');
      };
      if (timing === 'before') await answer();
      cancel.resolve(false);
      expect(await newer).toBe('stayed');
      if (timing === 'after') await answer();
      expect(session.binding()?.organizationId).toBe(ORGANIZATION);
    });

  test('the newest tap wins, also one on the organization the person is in', async () => {
    const held = Promise.withResolvers<Response>();
    const { session, client, sent } = await annaWith((request, count) =>
      count === 2 ? held.promise : inOrganizations(() => BOTH)(request),
    );
    await client.checkAccess();
    const before = session.binding();
    const earlier = client.chooseOrganization(OTHER_ORGANIZATION);
    await settled();
    // She went back, opened the list again and tapped the organization she is in. That needs no server.
    expect(await client.chooseOrganization(ORGANIZATION)).toBe('chosen');
    expect(sent.length).toBe(2);
    held.resolve(Response.json(meOf(ANNA, OTHER_ORGANIZATION)));
    expect(await earlier).toBe('replaced');
    expect(session.binding()).toEqual(before);
  });
});

const tooOld = () => Response.json(UPDATE_REQUIRED, { status: 426 });
const noSignal = () => Promise.reject(new TypeError('Network request failed'));

describe('the version of the app', () => {
  test('every request names platform, version and build: the check, the repeated one, an operation and a choice', async () => {
    const { session, client, sent } = await annaWith(
      (request, count) => (count === 1 ? verdict(401, 'unauthenticated') : me(request)),
      { refresh: async () => ({ kind: 'session', tokens: tokensOf(ANNA, 'anna-new') }) },
    );
    await client.checkAccess();
    await client.request(bindingOf(session), operation, z.unknown());
    await client.chooseOrganization(OTHER_ORGANIZATION);
    expect(sent.length).toBeGreaterThanOrEqual(4);
    for (const { app } of sent) expect(app).toEqual(['ios', '1.4.0', '27']);
  });

  test('update_required blocks the app from any answer, and the session stays on the phone', async () => {
    for (const from of [FIELD_SYNC_ME_PATH, FIELD_SYNC_OPERATIONS_PATH]) {
      const { session, client, phone } = await annaWith((request) =>
        request.url.endsWith(from) ? tooOld() : me(request),
      );
      await client.checkAccess();
      if (from !== FIELD_SYNC_ME_PATH)
        expect(await client.request(bindingOf(session), operation, results)).toEqual({
          kind: 'refused',
          status: 426,
          verdict: UPDATE_REQUIRED,
        });
      expect(session.state()).toEqual({ status: 'signedIn', check: 'outdated' });
      expect(phone.file).not.toBeNull();
    }
  });

  test('only the server’s whole verdict blocks: another 426 is a fault', async () => {
    for (const answer of [
      () => new Response('<html>Upgrade Required</html>', { status: 426 }),
      () => Response.json({ outcome: 'rejected', code: 'update_required' }, { status: 426 }),
      () => Response.json(UPDATE_REQUIRED, { status: 503 }),
    ]) {
      const { session, client } = await annaWith(answer);
      await client.checkAccess();
      expect(session.state()).toEqual({ status: 'signedIn', check: 'failed' });
    }
  });

  test('while blocked only the check goes out; no answer keeps the block, and the server’s yes ends it', async () => {
    let answer: (sent: Sent) => Response | Promise<Response> = tooOld;
    const { session, client, sent } = await annaWith((request) => answer(request));
    await client.checkAccess();
    const asked = sent.length;
    expect(await client.request(bindingOf(session), operation, results)).toEqual({ kind: 'failed' });
    expect(sent.length).toBe(asked);
    for (const none of [noSignal, () => verdict(503, 'unavailable')]) {
      answer = none;
      await client.checkAccess();
      expect(session.state()).toEqual({ status: 'signedIn', check: 'outdated' });
    }
    answer = me;
    await client.checkAccess();
    expect(session.state()).toEqual({ status: 'signedIn', check: 'confirmed' });
    answer = noSignal;
    await client.checkAccess();
    expect(session.state()).toEqual({ status: 'signedIn', check: 'offline' });
  });

  test('the next person meets the block too, also when the signal goes right after their sign-in', async () => {
    for (const next of [tooOld, noSignal]) {
      let answer: () => Response | Promise<Response> = tooOld;
      const { session, client } = await annaWith(() => answer());
      await client.checkAccess();
      session.signOutHere();
      await settled();
      const shown: string[] = [];
      session.subscribe(() => shown.push(JSON.stringify(session.state())));
      answer = next;
      await session.signIn('ben@example.test', 'x');
      await client.checkAccess();
      expect(session.binding()?.userId).toBe(BEN);
      expect(new Set(shown)).toEqual(
        new Set(['entering', 'outdated'].map((check) => JSON.stringify({ status: 'signedIn', check }))),
      );
    }
  });

  test('a start does not remember the block: without signal the app opens, and the server blocks it again', async () => {
    let answer: () => Response | Promise<Response> = tooOld;
    const { client, restarted } = await annaWith(() => answer());
    await client.checkAccess();
    const next = await restarted();
    expect(next.session.state()).toEqual({ status: 'signedIn', check: 'restored' });
    answer = noSignal;
    await next.client.checkAccess();
    expect(next.session.state()).toEqual({ status: 'signedIn', check: 'offline' });
    answer = tooOld;
    await next.client.checkAccess();
    expect(next.session.state()).toEqual({ status: 'signedIn', check: 'outdated' });
  });

  test('a request the block overtakes is not repeated with the renewed token', async () => {
    const renewal = Promise.withResolvers<RefreshResult>();
    let outdated = false;
    const { session, client, sent } = await annaWith(
      (request) => {
        if (request.url.endsWith(FIELD_SYNC_ME_PATH)) return outdated ? tooOld() : me(request);
        return request.token === 'Bearer access-anna'
          ? verdict(401, 'unauthenticated')
          : Response.json({ results: [] });
      },
      { refresh: () => renewal.promise },
    );
    await client.checkAccess();
    const posted = client.request(bindingOf(session), operation, results);
    await settled();
    outdated = true;
    await client.checkAccess();
    expect(session.state()).toEqual({ status: 'signedIn', check: 'outdated' });
    renewal.resolve({ kind: 'session', tokens: tokensOf(ANNA, 'anna-new') });
    expect(await posted).toEqual({ kind: 'failed' });
    expect(sent.filter(({ url }) => url.endsWith(FIELD_SYNC_OPERATIONS_PATH))).toHaveLength(1);
  });

  test('a yes to the request repeated with a renewed token opens the app when the refusal came before it', async () => {
    for (const asks of ['check', 'choice'] as const) {
      const renewal = Promise.withResolvers<RefreshResult>();
      let expired = false;
      const { session, client } = await annaWith(
        (request) => {
          if (request.url.endsWith(FIELD_SYNC_OPERATIONS_PATH)) return tooOld();
          return expired && request.token === 'Bearer access-anna'
            ? verdict(401, 'unauthenticated')
            : Response.json(meOf(ANNA, request.organization ?? ORGANIZATION));
        },
        { refresh: () => renewal.promise },
      );
      await client.checkAccess();
      const binding = bindingOf(session);
      expired = true;
      const asked = asks === 'check' ? client.checkAccess() : client.chooseOrganization(OTHER_ORGANIZATION);
      await settled();
      await client.request(binding, operation, results);
      expect(session.state()).toEqual({ status: 'signedIn', check: 'outdated' });
      renewal.resolve({ kind: 'session', tokens: tokensOf(ANNA, 'anna-new') });
      await asked;
      expect([asks, session.state()]).toEqual([asks, { status: 'signedIn', check: 'confirmed' }]);
    }
  });

  test('a yes the server gave before its newer refusal opens nothing, and the next one does', async () => {
    for (const asks of ['check', 'choice'] as const) {
      const late = Promise.withResolvers<Response>();
      let hangs = false;
      const { session, client } = await annaWith((request) => {
        if (request.url.endsWith(FIELD_SYNC_OPERATIONS_PATH)) return tooOld();
        return hangs ? late.promise : me(request);
      });
      await client.checkAccess();
      const binding = bindingOf(session);
      hangs = true;
      const asked = asks === 'check' ? client.checkAccess() : client.chooseOrganization(OTHER_ORGANIZATION);
      await settled();
      await client.request(binding, operation, results);
      late.resolve(Response.json(meOf(ANNA, asks === 'check' ? ORGANIZATION : OTHER_ORGANIZATION)));
      await asked;
      expect([asks, session.state()]).toEqual([asks, { status: 'signedIn', check: 'outdated' }]);
      expect(session.binding()).toEqual(binding);
      hangs = false;
      await client.checkAccess();
      expect(session.state()).toEqual({ status: 'signedIn', check: 'confirmed' });
    }
  });

  test('a yes that is still on its way through the app when the refusal arrives opens nothing either', async () => {
    for (const asks of ['check', 'choice'] as const)
      for (let turns = 0; turns < 24; turns += 1) {
        const yes = Promise.withResolvers<Response>();
        const no = Promise.withResolvers<Response>();
        let hangs = false;
        const { session, client } = await annaWith((request) => {
          if (request.url.endsWith(FIELD_SYNC_OPERATIONS_PATH)) return no.promise;
          return hangs ? yes.promise : me(request);
        });
        await client.checkAccess();
        hangs = true;
        const asked = asks === 'check' ? client.checkAccess() : client.chooseOrganization(OTHER_ORGANIZATION);
        const posted = client.request(bindingOf(session), operation, results);
        await settled();
        const checks: string[] = [];
        session.subscribe(() => {
          const now = session.state();
          if (now.status === 'signedIn') checks.push(now.check);
        });
        yes.resolve(Response.json(meOf(ANNA, asks === 'check' ? ORGANIZATION : OTHER_ORGANIZATION)));
        for (let turn = 0; turn < turns; turn += 1) await null;
        no.resolve(tooOld());
        await Promise.all([asked, posted]);
        const refusedAt = checks.indexOf('outdated');
        const reopened = refusedAt >= 0 && checks.slice(refusedAt).includes('confirmed');
        expect({ asks, turns, reopened }).toEqual({ asks, turns, reopened: false });
      }
  });

  test('the return of the network asks again after a check that still hangs on the old connection', async () => {
    let answer: (sent: Sent) => Response | Promise<Response> = tooOld;
    const { session, client, sent } = await annaWith((request) => answer(request));
    await client.checkAccess();
    const old = Promise.withResolvers<Response>();
    answer = () => old.promise;
    const before = sent.length;
    const hanging = client.checkAccess();
    await settled();
    // Two returns ask once more, not twice.
    const returns = [client.networkReturned(), client.networkReturned()];
    answer = me;
    old.reject(new TypeError('Network request failed'));
    await Promise.all([hanging, ...returns]);
    expect(session.state()).toEqual({ status: 'signedIn', check: 'confirmed' });
    expect(sent.length - before).toBe(2);
  });

  test('the return of the network asks once where no check runs, or where the running one gets its answer', async () => {
    const { client, sent } = await annaWith(me);
    await client.networkReturned();
    expect(sent).toHaveLength(1);
    await Promise.all([client.checkAccess(), client.networkReturned()]);
    expect(sent).toHaveLength(2);
  });
});

test('a job refusal reaches the screen before the membership check returns', async () => {
  const pending = Promise.withResolvers<Response>();
  const { session, client } = await annaWith((request, count) =>
    count === 1
      ? me(request)
      : request.url.endsWith(FIELD_SYNC_ME_PATH)
        ? pending.promise
        : verdict(403, 'forbidden'),
  );
  await client.checkAccess();
  let refused = false;
  const answer = client.request(
    bindingOf(session),
    {
      path: '/api/field-sync/v1/jobs/1',
      onForbidden: () => {
        refused = true;
      },
    },
    z.unknown(),
  );
  await settled();
  const duringCheck = refused;
  pending.resolve(Response.json(meOf(ANNA)));
  await answer;
  expect(duringCheck).toBe(true);
});
