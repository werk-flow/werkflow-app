// A staging journey's browser sends no hop, redirects included, to an origin the boundary refuses,
// and only hops to staging carry the bypass. Every value here is made up.
import { expect, test } from 'bun:test';

import { STAGING_ORIGIN, type BrowserRequest } from './boundary';
import { navigationTo, sendThroughBoundary, type FetchedResponse, type RouteHop } from './route';

const DEV = 'devref0000000000000';
const SECRET = 'MadeUpBypassSecret0123456789abcd';

type Sent = {
  url: string;
  headers: Record<string, string> | undefined;
  method: string | undefined;
  postData: string | Buffer | undefined;
};

/** A route whose network answers from `answers` by URL; it records each hop it sent. */
function fakeRoute(
  request: BrowserRequest & { method: string },
  answers: Record<string, { status: number; location?: string }>,
) {
  const sent: Sent[] = [];
  const outcome: { fulfilled?: unknown; aborted: boolean } = { aborted: false };
  const route: RouteHop = {
    request: { ...request, headers: { accept: '*/*' } },
    fetch: async (options) => {
      const url = options.url ?? request.url;
      sent.push({ url, headers: options.headers, method: options.method, postData: options.postData });
      const answer = answers[url] ?? { status: 200 };
      const response: FetchedResponse = {
        status: () => answer.status,
        headers: () => (answer.location ? { location: answer.location } : {}),
      };
      return response;
    },
    fulfill: async (response) => {
      outcome.fulfilled = response;
    },
    fulfillPage: async (html) => {
      outcome.fulfilled = { html };
    },
    abort: async () => {
      outcome.aborted = true;
    },
  };
  const refused: string[] = [];
  const fatal: string[] = [];
  const run = (organizationId?: string) =>
    sendThroughBoundary(
      route,
      DEV,
      SECRET,
      (hop, failed) => (failed ? fatal : refused).push(hop.url),
      organizationId,
    );
  return { sent, outcome, refused, fatal, run, headers: route.request.headers };
}

const asset = (url: string, method = 'GET') => ({ url, method, navigation: false, mainFrame: true });
const page = (url: string) => ({ url, method: 'GET', navigation: true, mainFrame: true });

test('a staging redirect to a refused origin never reaches it, whether page or asset', async () => {
  for (const request of [page(`${STAGING_ORIGIN}/go`), asset(`${STAGING_ORIGIN}/api/go`)]) {
    const route = fakeRoute(request, {
      [request.url]: { status: 302, location: 'https://app.werk-flow.app/x' },
    });
    await route.run();
    expect(route.sent.map((hop) => hop.url)).toEqual([request.url]);
    expect(route.outcome.aborted).toBe(true);
    expect(route.refused).toEqual(['https://app.werk-flow.app/x']);
  }
});

test("a page's redirect becomes a new navigation, so the browser's next request passes the route", async () => {
  const route = fakeRoute(page(`${STAGING_ORIGIN}/upgrade/bestaetigt`), {
    [`${STAGING_ORIGIN}/upgrade/bestaetigt`]: { status: 303, location: '/onboarding/create-organization' },
  });
  await route.run();
  expect(route.sent).toHaveLength(1);
  expect(route.outcome.fulfilled).toEqual({
    html: navigationTo(`${STAGING_ORIGIN}/onboarding/create-organization`),
  });
});

test("an asset's redirect is followed hop by hop, and the bypass stays on staging's hops", async () => {
  const route = fakeRoute(asset(`${STAGING_ORIGIN}/api/file`), {
    [`${STAGING_ORIGIN}/api/file`]: { status: 302, location: `https://${DEV}.supabase.co/storage/x` },
  });
  await route.run();
  expect(route.sent).toEqual([
    {
      url: `${STAGING_ORIGIN}/api/file`,
      headers: { accept: '*/*', 'x-vercel-protection-bypass': SECRET },
      method: undefined,
      postData: undefined,
    },
    {
      url: `https://${DEV}.supabase.co/storage/x`,
      headers: undefined,
      method: undefined,
      postData: undefined,
    },
  ]);
  expect(route.outcome.aborted).toBe(false);
});

test('a form post redirected to another host with 301, 302 or 303 never carries its body there, nor on the hop after it', async () => {
  const start = `${STAGING_ORIGIN}/api/form`;
  const host = `https://${DEV}.supabase.co/storage`;
  for (const status of [301, 302, 303]) {
    const route = fakeRoute(asset(start, 'POST'), {
      [start]: { status, location: `${host}/a` },
      [`${host}/a`]: { status: 307, location: `${host}/b` },
    });
    await route.run();
    // Without its own method and body, a hop repeats the browser's request.
    expect(route.sent.slice(1).map(({ url, method, postData }) => ({ url, method, postData }))).toEqual([
      { url: `${host}/a`, method: 'GET', postData: Buffer.alloc(0) },
      { url: `${host}/b`, method: 'GET', postData: Buffer.alloc(0) },
    ]);
  }
});

test('a 303 after a PUT sends a GET with no upload body', async () => {
  const start = STAGING_ORIGIN + '/upload';
  const route = fakeRoute(asset(start, 'PUT'), { [start]: { status: 303, location: '/done' } });
  await route.run();
  expect(route.sent[1]?.method).toBe('GET');
  // On its own: a partial match accepts a body with bytes in it.
  expect(route.sent[1]?.postData).toEqual(Buffer.alloc(0));
});

test('a refresh preserves a query parameter that looks like an HTML entity', () => {
  expect(navigationTo(STAGING_ORIGIN + '/done?a=1&b=2&copy;=3')).toContain('?a=1&amp;b=2&amp;copy;=3');
});

test('an empty photo organization id still blocks direct database writes', async () => {
  const url = `https://${DEV}.supabase.co/rest/v1/files`;
  const route = fakeRoute(asset(url, 'POST'), {});
  await route.run('');
  expect(route.sent).toHaveLength(0);
  expect(route.outcome.aborted).toBe(true);
  expect(route.refused).toEqual([url]);
});

test('outside photo mode a redirect cannot replay an authorization header', async () => {
  const start = `https://${DEV}.supabase.co/rest/v1/files`;
  const route = fakeRoute(asset(start), { [start]: { status: 307, location: STAGING_ORIGIN + '/next' } });
  route.headers.authorization = 'Bearer made-up';
  await route.run();
  expect(route.sent.map((hop) => hop.url)).toEqual([start]);
  expect(route.outcome.aborted).toBe(true);
  expect(route.fatal).toEqual([STAGING_ORIGIN]);
});

test('a photo redirect fails with only the origin and never replays credentials or the link', async () => {
  const org = '470b20c3-c71e-4936-b88f-0531dcea1206';
  const file = 'f302c977-4980-4859-804d-e6e2d3122391';
  const bucket = `https://${'ab'.repeat(16)}.eu.r2.cloudflarestorage.com`;
  const signed = `${bucket}/werkflow-documents-dev/${org}/staging/fotos/${file}/${file}.jpg?X-Amz-Signature=${'cd'.repeat(32)}`;
  const auth = `https://${DEV}.supabase.co`;
  for (const [request, location] of [
    [asset(auth + '/rest/v1/files'), signed],
    [asset(STAGING_ORIGIN + '/upload', 'PUT'), signed],
    [asset(STAGING_ORIGIN + '/api/fotos/senden', 'POST'), auth + '/auth/v1/token'],
    [asset(STAGING_ORIGIN + '/upload', 'PUT'), STAGING_ORIGIN + '/next?token=hidden'],
  ] as const) {
    const route = fakeRoute(request, { [request.url]: { status: 307, location } });
    if (request.url.startsWith(auth))
      Object.assign(route.headers, { authorization: 'Bearer made-up', apikey: 'made-up' });
    await route.run(org);
    expect(route.sent.map((hop) => hop.url)).toEqual([request.url]);
    expect(route.outcome.aborted).toBe(true);
    expect(route.fatal).toEqual([new URL(location).origin]);
  }
});

test('photo sign-in opens the dashboard as a fresh navigation without replaying the request', async () => {
  const start = STAGING_ORIGIN + '/';
  const route = fakeRoute(page(start), { [start]: { status: 307, location: '/dashboard' } });
  await route.run('470b20c3-c71e-4936-b88f-0531dcea1206');
  expect(route.sent).toHaveLength(1);
  expect(route.outcome.fulfilled).toEqual({ html: navigationTo(STAGING_ORIGIN + '/dashboard') });
});

test("a signed-out prefetch of the login page's logo link is dropped without failing the photo journey", async () => {
  const org = '470b20c3-c71e-4936-b88f-0531dcea1206';
  const logo = STAGING_ORIGIN + '/?_rsc=made-up';
  const run = async (url: string, location: string, prefetch: boolean, method = 'GET') => {
    const route = fakeRoute(asset(url, method), { [url]: { status: 307, location } });
    if (prefetch) route.headers['next-router-prefetch'] = '1';
    await route.run(org);
    expect(route.sent.map((hop) => hop.url)).toEqual([url]);
    expect(route.outcome).toEqual({ aborted: true });
    return { refused: route.refused, fatal: route.fatal };
  };
  expect(await run(logo, '/login', true)).toEqual({ refused: [STAGING_ORIGIN], fatal: [] });
  const fatal = { refused: [], fatal: [STAGING_ORIGIN] };
  expect(await run(logo, '/login', false)).toEqual(fatal);
  expect(await run(logo, '/login', true, 'POST')).toEqual(fatal);
  expect(await run(logo, '/login?token=hidden', true)).toEqual(fatal);
  expect(await run(STAGING_ORIGIN + '/auftraege', '/login', true)).toEqual(fatal);
});

test('a prefetch that carries credentials fails the journey on a redirect, in and outside photo mode', async () => {
  const logo = STAGING_ORIGIN + '/?_rsc=made-up';
  for (const org of [undefined, '470b20c3-c71e-4936-b88f-0531dcea1206'])
    for (const header of ['authorization', 'apikey', 'cookie']) {
      const route = fakeRoute(asset(logo), { [logo]: { status: 307, location: '/login' } });
      Object.assign(route.headers, { 'next-router-prefetch': '1', [header]: 'made-up' });
      await route.run(org);
      expect(route.outcome).toEqual({ aborted: true });
      expect({ refused: route.refused, fatal: route.fatal }).toEqual({
        refused: [],
        fatal: [STAGING_ORIGIN],
      });
    }
});
