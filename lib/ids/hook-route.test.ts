// The IDS Connect return address (werk-flow/werkflow-planning#829; design on
// #736, section 3): the actual route handler and proxy with only the database
// calls, the session client and the cookie store replaced. The token is the
// only authority: another organization's session cookie changes nothing, the
// response sets no cookie, and the database call names no organization or user.
// Unknown, used and expired tokens answer alike; size, encoding and DTD
// refusals still use the token up; and no basket value, token or address ever
// reaches a log. The file spawns itself: module mocks stay in the child.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { expect, mock, spyOn, test } from 'bun:test';

const FIXTURE_FLAG = 'IDS_HOOK_ROUTE_FIXTURE';

type RpcCall = { name: string; args: Record<string, unknown> };
type StoreAnswer =
  | { data: unknown; error: { code: string; message: string; details?: string } | null }
  | 'throws';

async function runFixture(): Promise<void> {
  const logged: string[] = [];
  const capture =
    (stream: string) =>
    (...parts: unknown[]) => {
      logged.push(
        `${stream} ${parts.map((part) => (part instanceof Error ? `${part.name} ${part.message} ${part.stack ?? ''}` : JSON.stringify(part))).join(' ')}`,
      );
    };
  for (const method of ['error', 'warn', 'log', 'info', 'debug'] as const) {
    spyOn(console, method).mockImplementation(capture(method));
  }

  // Fixture-only key for the rate limiter's subject hash; lib/security/rate-limit.test.ts covers the limits.
  process.env.EMAIL_OTP_HASH_SECRET = 'fixture-only-rate-limit-secret';
  const calls: RpcCall[] = [];
  let limiter: { data: unknown; error: { code: string; message: string } | null } = {
    data: true,
    error: null,
  };
  let store: StoreAnswer = { data: { outcome: 'empfangen', basketId: 'b1' }, error: null };
  let cookieReads = 0;
  let sessionClients = 0;
  let proxySessionClients = 0;

  mock.module('server-only', () => ({}));
  mock.module('next/headers', () => ({
    cookies: async () => {
      cookieReads += 1;
      throw new Error('the return address read the cookie store');
    },
  }));
  mock.module('@/lib/supabase/server', () => ({
    createSupabaseServerClient: async () => {
      sessionClients += 1;
      throw new Error('the return address built a session client');
    },
  }));
  mock.module('@/lib/env/public', () => ({
    getSupabaseUrl: () => 'http://auth.internal',
    getSupabasePublishableKey: () => 'publishable',
  }));
  mock.module('@supabase/ssr', () => ({
    createServerClient: (
      _url: string,
      _key: string,
      options: { cookies: { setAll: (cookies: unknown[]) => void } },
    ) => {
      proxySessionClients += 1;
      return {
        auth: {
          getSession: async () => {
            // A refresh that would set a new session cookie.
            options.cookies.setAll([{ name: 'sb-auth-token', value: 'refreshed', options: {} }]);
            return { data: { session: { access_token: 'token' } }, error: null };
          },
        },
      };
    },
  }));
  mock.module('@/lib/supabase/admin', () => ({
    createSupabaseAdminClient: () => ({
      rpc: async (name: string, args: Record<string, unknown>) => {
        calls.push({ name, args });
        if (name === 'consume_rate_limit') return limiter;
        if (store === 'throws') throw new Error(`fetch failed for ${JSON.stringify(args)}`);
        return store;
      },
    }),
  }));

  const { GET, POST } = await import('@/app/api/ids/warenkorb/[token]/route');
  const { proxy, config } = await import('../../proxy');
  const { standInBasketRequest } = await import('@/lib/testing/ids-stand-in');
  const { hashHookToken } = await import('./hook-token');
  const { NextRequest } = await import('next/server');

  const freshToken = () => randomBytes(32).toString('base64url');
  const hookUrl = (token: string) => `https://app.example.test/api/ids/warenkorb/${token}`;
  // Another organization's signed-in session in the same browser, and its organization hints.
  const foreignSession = {
    cookie:
      'sb-127-auth-token=base64-foreign-session; werkflow-current-org=40000000-0000-4000-8000-0000000000bb',
    'x-werkflow-organization': '40000000-0000-4000-8000-0000000000bb',
    'x-forwarded-for': '203.0.113.7',
  };

  async function send(request: Request, token: string) {
    const response = await POST(request, { params: Promise.resolve({ token }) });
    return { status: response.status, body: await response.text(), headers: response.headers };
  }
  const receiveCalls = () => calls.filter((call) => call.name === 'receive_ids_basket');
  const reset = () => {
    calls.length = 0;
    limiter = { data: true, error: null };
    store = { data: { outcome: 'empfangen', basketId: 'b1' }, error: null };
  };

  // A received basket lands under the token alone; the foreign session is never read and no cookie is set.
  {
    reset();
    const token = freshToken();
    const answer = await send(standInBasketRequest(hookUrl(token), 'three-lines', foreignSession), token);
    assert.equal(answer.status, 200);
    assert.match(answer.body, /Warenkorb übernommen/);
    assert.equal(answer.headers.get('set-cookie'), null, 'the return address set a cookie');
    assert.equal(answer.headers.get('cache-control'), 'no-store');
    const [stored, ...more] = receiveCalls();
    assert.equal(more.length, 0);
    assert.deepEqual(Object.keys(stored?.args ?? {}).sort(), [
      'p_failure',
      'p_header',
      'p_lines',
      'p_return_flag_missing',
      'p_return_kind',
      'p_token_hash',
    ]);
    assert.equal(stored?.args.p_token_hash, hashHookToken(token));
    assert.equal(stored?.args.p_return_kind, 'warenkorb');
    assert.equal(stored?.args.p_failure, null);
    assert.equal(Array.isArray(stored?.args.p_lines) && stored.args.p_lines.length, 3);
    assert.doesNotMatch(JSON.stringify(stored?.args), /4000-8000-0000000000bb|foreign-session/);
    // The limiter counts per client address, never per session.
    assert.equal(calls[0]?.name, 'consume_rate_limit');
    assert.equal(calls[0]?.args.p_action, 'ids_basket_receive');
    assert.equal(cookieReads, 0, 'the return address read the cookie store');
    assert.equal(sessionClients, 0, 'the return address built a session client');
  }

  // The shop's ordered flag reaches the store.
  {
    reset();
    const token = freshToken();
    await send(standInBasketRequest(hookUrl(token), 'ordered'), token);
    assert.equal(receiveCalls()[0]?.args.p_return_kind, 'bestellt');
  }

  // Unknown, used and expired tokens look alike to the shop: one status and one page, whatever the body.
  {
    reset();
    const malformedToken = await send(standInBasketRequest(hookUrl('kurz'), 'three-lines'), 'kurz');
    assert.equal(calls.length, 0, 'a token of the wrong shape reached the limiter or the store');
    store = { data: { outcome: 'unbekannt', basketId: null }, error: null };
    const token = freshToken();
    const unknownWithBasket = await send(standInBasketRequest(hookUrl(token), 'three-lines'), token);
    const unknownWithBrokenBody = await send(standInBasketRequest(hookUrl(token), 'external-entity'), token);
    const unknownTooLarge = await send(standInBasketRequest(hookUrl(token), 'too-large'), token);
    for (const answer of [unknownWithBasket, unknownWithBrokenBody, unknownTooLarge]) {
      assert.equal(answer.status, malformedToken.status);
      assert.equal(answer.body, malformedToken.body);
    }
    assert.equal(malformedToken.status, 410);
    // A lost access answers as an unknown token too, also for an empty basket.
    store = { data: { outcome: 'fehlgeschlagen', basketId: 'b1', failure: 'kein_zugriff' }, error: null };
    for (const scenario of ['three-lines', 'empty', 'external-entity'] as const) {
      const lostAccess = await send(standInBasketRequest(hookUrl(token), scenario), token);
      assert.equal(lostAccess.status, malformedToken.status, scenario);
      assert.equal(lostAccess.body, malformedToken.body, scenario);
    }
    store = { data: { outcome: 'fehlgeschlagen', basketId: 'b1', failure: 'leer' }, error: null };
    const empty = await send(standInBasketRequest(hookUrl(token), 'empty'), token);
    assert.match(empty.body, /Der Warenkorb war leer/);
  }

  // Size, encoding and DTD refusals use the token up with a fixed failure and store no content.
  for (const [scenario, failure, status] of [
    ['too-large', 'zu_gross', 413],
    ['too-many-lines', 'zu_gross', 413],
    ['external-entity', 'unlesbar', 400],
    ['entity-bomb', 'unlesbar', 400],
    ['no-warenkorb-field', 'unlesbar', 400],
  ] as const) {
    reset();
    store = { data: { outcome: 'fehlgeschlagen', basketId: 'b1', failure }, error: null };
    const token = freshToken();
    const answer = await send(standInBasketRequest(hookUrl(token), scenario), token);
    assert.equal(answer.status, status, scenario);
    const [stored] = receiveCalls();
    assert.deepEqual(
      stored?.args,
      {
        p_token_hash: hashHookToken(token),
        p_failure: failure,
        p_return_kind: null,
        p_return_flag_missing: null,
        p_header: null,
        p_lines: null,
      },
      scenario,
    );
  }
  {
    reset();
    store = { data: { outcome: 'fehlgeschlagen', basketId: 'b1', failure: 'zu_gross' }, error: null };
    const token = freshToken();
    const declared = await send(
      new Request(hookUrl(token), {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'content-length': String(3 * 1024 * 1024),
        },
        body: 'warenkorb=%3CWarenkorb%2F%3E',
      }),
      token,
    );
    assert.equal(declared.status, 413);
    assert.equal(receiveCalls()[0]?.args.p_failure, 'zu_gross');
    reset();
    store = { data: { outcome: 'fehlgeschlagen', basketId: 'b1', failure: 'unlesbar' }, error: null };
    const shiftJis = await send(
      new Request(hookUrl(token), {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: `warenkorb=${encodeURIComponent('<?xml version="1.0" encoding="Shift_JIS"?><Warenkorb/>')}`,
      }),
      token,
    );
    assert.equal(shiftJis.status, 400);
    assert.equal(receiveCalls()[0]?.args.p_failure, 'unlesbar');
    reset();
    const latin = await send(standInBasketRequest(hookUrl(token), 'latin1'), token);
    assert.equal(latin.status, 200);
    assert.match(JSON.stringify(receiveCalls()[0]?.args.p_lines), /Kugelhahn ¾\\" Größe/);
  }

  // The limiter refuses before anything is read or stored, and a limiter that cannot decide refuses too.
  {
    reset();
    limiter = { data: false, error: null };
    const token = freshToken();
    assert.equal((await send(standInBasketRequest(hookUrl(token), 'three-lines'), token)).status, 429);
    limiter = { data: null, error: { code: '08006', message: 'connection failure' } };
    const undecided = await send(standInBasketRequest(hookUrl(token), 'three-lines'), token);
    assert.equal(undecided.status, 503);
    // Nothing was stored yet, so the same post may come again.
    assert.match(undecided.body, /Versuch es in ein paar Minuten noch einmal/);
    assert.equal(receiveCalls().length, 0);
  }

  // A store without a confirmed answer may have saved the basket and used the link up:
  // the page says it is unconfirmed and never asks to send the same post again.
  {
    reset();
    const token = freshToken();
    for (const answer of [
      { data: null, error: { code: 'P0001', message: 'invalid_input' } },
      // An answer of another shape is no receipt either.
      { data: [{ outcome: 'empfangen', basketId: 'b1' }], error: null },
      'throws',
    ] satisfies StoreAnswer[]) {
      store = answer;
      for (const scenario of ['three-lines', 'external-entity'] as const) {
        const unconfirmed = await send(standInBasketRequest(hookUrl(token), scenario), token);
        assert.equal(unconfirmed.status, 503, scenario);
        assert.match(unconfirmed.body, /nicht bestätigen, ob dein Warenkorb angekommen ist/, scenario);
        assert.doesNotMatch(unconfirmed.body, /Versuch es/, scenario);
      }
    }
  }

  // GET is not the shop's post.
  {
    const answer = await GET();
    assert.equal(answer.status, 405);
    assert.equal(answer.headers.get('allow'), 'POST');
  }

  // No log call carries a basket value, the token, its hash or the client address.
  {
    logged.length = 0;
    const MARKER = 'MARKER7f3a';
    const field = (name: string) => `<${name}>${MARKER}</${name}>`;
    const markedXml = [
      '<?xml version="1.0"?><Warenkorb><WarenkorbInfo>',
      field('RueckgabeKZ'),
      '</WarenkorbInfo><Order><OrderInfo>',
      ['InquiryNo', 'OfferNo', 'PartNo', 'OrderConfNo', 'ModeOfShipment', 'Cur', 'ZusatzText', 'Kommission']
        .map(field)
        .join(''),
      '</OrderInfo>',
      `<CustomerInfo>${field('IDNo')}<Address>${['Name1', 'Street', 'City', 'Contact', 'Phone', 'Email'].map(field).join('')}</Address></CustomerInfo>`,
      `<OrderItem><RefItems>${field('Customer')}${field('Supplier')}</RefItems>`,
      ['ItemChara', 'ArtNo', 'QU', 'Kurztext', 'Langtext', 'Hinweis', 'Fehlertext'].map(field).join(''),
      '<Qty>1</Qty></OrderItem></Order></Warenkorb>',
    ].join('');
    const marked = (token: string, xml = markedXml) =>
      new Request(hookUrl(token), {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', ...foreignSession },
        body: `warenkorb=${encodeURIComponent(xml)}`,
      });
    const tokens: string[] = [];
    const run = async (answer: StoreAnswer, xml?: string) => {
      reset();
      store = answer;
      const token = freshToken();
      tokens.push(token);
      await send(marked(token, xml), token);
    };
    // A refused line, a stored basket, and every failure path whose error could quote the post.
    await run(
      { data: { outcome: 'empfangen', basketId: 'b1' }, error: null },
      markedXml.replace('<Qty>1</Qty>', `<Qty>${MARKER}</Qty>`),
    );
    await run({ data: { outcome: 'empfangen', basketId: 'b1' }, error: null });
    await run({ data: null, error: { code: 'P0001', message: `value ${MARKER}`, details: MARKER } });
    await run('throws');
    await run(
      { data: { outcome: 'empfangen', basketId: 'b1' }, error: null },
      `<!DOCTYPE x [<!ENTITY ${MARKER} "x">]>${markedXml}`,
    );
    await run({ data: { outcome: 'empfangen', basketId: 'b1' }, error: null }, `${markedXml}<${MARKER}`);
    assert.ok(logged.length >= 4, `expected the failures to be logged, got ${logged.length}`);
    for (const line of logged) {
      assert.ok(!line.includes(MARKER), `a log call carried a basket value: ${line.slice(0, 80)}`);
      assert.ok(!line.includes('203.0.113.7'), 'a log call carried the client address');
      for (const token of tokens) {
        assert.ok(
          !line.includes(token) && !line.includes(hashHookToken(token)),
          'a log call carried the token',
        );
      }
    }
  }

  // The proxy never reaches the return address, and would build no session client for it if it did.
  {
    const matchers = config.matcher;
    for (const matcher of matchers) {
      assert.ok(
        !matcher.startsWith('/api/ids') && !matcher.startsWith('/:') && !matcher.startsWith('/api/:'),
        matcher,
      );
    }
    proxySessionClients = 0;
    const token = freshToken();
    const passed = await proxy(new NextRequest(hookUrl(token), { method: 'POST', headers: foreignSession }));
    assert.equal(proxySessionClients, 0, 'the proxy built a session client for the return address');
    assert.equal(passed.headers.get('set-cookie'), null);
    assert.equal(passed.headers.get('x-middleware-next'), '1');
    // The same session on an app page is refreshed, so the mock above is live.
    const page = await proxy(
      new NextRequest('https://app.example.test/inventar', { headers: foreignSession }),
    );
    assert.equal(proxySessionClients, 1);
    assert.notEqual(page.headers.get('set-cookie'), null);
  }
}

if (process.env[FIXTURE_FLAG] === '1') {
  await runFixture();
} else {
  test('the IDS return address trusts only its token, sets no cookie, refuses unsafe bodies and logs no basket value', async () => {
    const child = Bun.spawn([process.execPath, import.meta.path], {
      cwd: `${import.meta.dir}/../..`,
      env: { ...process.env, [FIXTURE_FLAG]: '1' },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const [code, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    expect(code, `${stdout}\n${stderr}`).toBe(0);
  });
}
