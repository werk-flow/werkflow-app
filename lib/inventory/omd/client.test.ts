import { afterAll, afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { startOmdStandIn } from '@/lib/testing/omd-stand-in';
import { fetchOmdArticle } from './client';

let standIn: Awaited<ReturnType<typeof startOmdStandIn>>;
const errors = spyOn(console, 'error').mockImplementation(() => {});
afterAll(() => errors.mockRestore());
beforeEach(async () => {
  standIn = await startOmdStandIn();
  errors.mockClear();
});
afterEach(async () => {
  await standIn.close();
});

function read(articleNumber: string, login = standIn.login) {
  return fetchOmdArticle({
    wholesalerKey: 'nordrohr',
    transport: standIn.transport,
    knownWholesalers: [standIn.wholesaler],
    login,
    articleNumber,
  });
}

test('a net price keeps its basis, mapped unit, texts, identifiers and groups in a staged line', async () => {
  expect(await read('net')).toMatchObject({
    success: true,
    line: {
      kind: 'article',
      article_number: 'net',
      name: 'Kupferrohr 15 mm',
      name_addition: 'für Testanlagen',
      unit_text: 'meter',
      price_kind: 'net',
      price_cents: 12345,
      price_quantity: 100,
      ean: '0000000000017',
      main_product_group: '012',
      product_group: '01234',
    },
  });
  expect(standIn.requests).toHaveLength(2);
  expect(standIn.requests[0]?.form.get('grant_type')).toBe('password');
  expect(standIn.requests[1]?.query.get('customerId')).toBe('40711');
});

test('without a net price the list price keeps its kind for the existing rebate rule', async () => {
  expect(await read('list')).toMatchObject({
    success: true,
    line: { price_kind: 'list', price_cents: 15000 },
  });
});

test('a three-decimal amount rounds once, half away from zero', async () => {
  expect(await read('rounding')).toMatchObject({ success: true, line: { price_cents: 12346 } });
});

test.each([
  ['unit', 'unknown_unit'],
  ['on-request', 'price_on_request'],
  ['no-price', 'missing_price'],
  ['empty', 'empty_response'],
  ['malformed', 'invalid_product'],
  ['mismatch', 'article_mismatch'],
  ['padded-reply', 'article_mismatch'],
  ['redirect', 'redirect_refused'],
  ['status-401', 'access_denied'],
  ['status-403', 'access_denied'],
  ['status-429', 'throttled'],
  ['status-503', 'throttled'],
  ['status-404', 'not_found'],
  ['status-950', 'alternative_product'],
  ['status-951', 'successor_product'],
  ['status-952', 'ambiguous_product'],
  ['status-960', 'inactive_product'],
  ['status-500', 'provider_error'],
] as const)('%s is a named refusal and never retries or returns a staged line', async (article, error) => {
  const result = await read(article);
  expect(result).toEqual({ success: false, error });
  expect(standIn.requests).toHaveLength(2);
  expect(JSON.stringify(errors.mock.calls)).not.toContain('provider-body-must-stay-private');
});

test.each(['status-401', 'status-403', 'status-429', 'status-503', 'redirect'])(
  'token refusal %s sends no product request or private log data',
  async (userName) => {
    expect((await read('net', { ...standIn.login, userName })).success).toBe(false);
    expect(standIn.requests).toHaveLength(1);
    const logs = JSON.stringify(errors.mock.calls);
    for (const secret of [
      'invented-password',
      'invented-token',
      'provider-body-must-stay-private',
      '40711',
      'http://',
    ])
      expect(logs).not.toContain(secret);
  },
);

test.each(['token', 'product', 'body'])(
  'a stalled %s request ends through the client deadline',
  async (phase) => {
    const result = await fetchOmdArticle({
      wholesalerKey: 'nordrohr',
      transport: standIn.transport,
      knownWholesalers: [standIn.wholesaler],
      login: { ...standIn.login, userName: phase === 'token' ? 'slow' : 'sonnenberg' },
      articleNumber: phase === 'product' ? 'slow' : phase === 'body' ? 'slow-body' : 'net',
      deadlineMs: 100,
    });
    expect(result).toEqual({ success: false, error: 'timeout' });
    expect(standIn.requests.at(-1)?.stall).toBe(phase);
    expect(standIn.requests).toHaveLength(phase === 'token' ? 1 : 2);
  },
);

test('an unsafe token is refused before a product request', async () => {
  expect(await read('net', { ...standIn.login, userName: 'invalid-token' })).toEqual({
    success: false,
    error: 'invalid_token',
  });
  expect(standIn.requests).toHaveLength(1);
});

test.each(['token', 'product'])('an oversized chunked %s body is refused before staging', async (phase) => {
  const result = await read(phase === 'product' ? 'oversized' : 'net', {
    ...standIn.login,
    userName: phase === 'token' ? 'oversized' : standIn.login.userName,
  });
  expect(result).toEqual({ success: false, error: 'response_too_large' });
  expect(standIn.requests).toHaveLength(phase === 'token' ? 1 : 2);
});

test.each(['customer_number', 'both'] as const)(
  'login variant %s carries the customer number without changing its password',
  async (loginVariant) => {
    const omd = standIn.wholesaler.omd;
    expect(omd).not.toBeNull();
    if (!omd) return;
    const result = await fetchOmdArticle({
      wholesalerKey: 'nordrohr',
      transport: standIn.transport,
      knownWholesalers: [{ ...standIn.wholesaler, omd: { ...omd, loginVariant } }],
      login: { ...standIn.login, userName: loginVariant === 'customer_number' ? '' : standIn.login.userName },
      articleNumber: 'net',
    });
    expect(result.success).toBe(true);
    expect(standIn.requests[0]?.form.get('username')).toBe(
      loginVariant === 'both' ? 'sonnenberg\t40711' : '40711',
    );
  },
);

test.each([
  'http://nordrohr.example/token',
  'https://user:password@nordrohr.example/token',
  'https://nordrohr.example/token?secret=foo',
  'https://nordrohr.example/token#secret',
  'invalid-url',
])('unsafe address %s sends no login', async (tokenUrl) => {
  const omd = standIn.wholesaler.omd;
  if (!omd) throw new Error('Stand-in must offer OMD.');
  expect(
    await fetchOmdArticle({
      wholesalerKey: 'nordrohr',
      transport: standIn.transport,
      knownWholesalers: [{ ...standIn.wholesaler, omd: { ...omd, tokenUrl } }],
      login: standIn.login,
      articleNumber: 'net',
    }),
  ).toEqual({ success: false, error: 'unsafe_endpoint' });
  expect(standIn.requests).toHaveLength(0);
});

test('an article number is compared exactly without trimming only the response', async () => {
  expect(await read(' net ')).toMatchObject({ success: true, line: { article_number: ' net ' } });
});

test('an unknown wholesaler sends no credentials', async () => {
  expect(
    await fetchOmdArticle({
      wholesalerKey: 'foreign',
      transport: standIn.transport,
      knownWholesalers: [standIn.wholesaler],
      login: standIn.login,
      articleNumber: 'net',
    }),
  ).toEqual({ success: false, error: 'connection_unavailable' });
  expect(standIn.requests).toHaveLength(0);
});

test('a two-chunk response preserves a UTF-8 character split between reader chunks', async () => {
  const transport = Object.assign(
    async (url: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> => {
      const response = await standIn.transport(url, init);
      if (init?.method === 'POST') return response;
      const bytes = new Uint8Array(await response.arrayBuffer());
      const split = bytes.indexOf(0xc3) + 1;
      expect(split).toBeGreaterThan(0);
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(bytes.slice(0, split));
            controller.enqueue(bytes.slice(split));
            controller.close();
          },
        }),
        { status: response.status, headers: response.headers },
      );
    },
    { preconnect: standIn.transport.preconnect },
  );
  expect(
    await fetchOmdArticle({
      wholesalerKey: 'nordrohr',
      knownWholesalers: [standIn.wholesaler],
      login: standIn.login,
      articleNumber: 'net',
      transport,
    }),
  ).toMatchObject({
    success: true,
    line: { name_addition: 'für Testanlagen', price_cents: 12345 },
  });
  expect(standIn.requests).toHaveLength(2);
});

test("the supplied transport cannot be replaced by another test's global fetch stub", async () => {
  const replaced = spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 200 }));
  try {
    expect(await read('net')).toMatchObject({ success: true, line: { price_cents: 12345 } });
    expect(replaced).not.toHaveBeenCalled();
  } finally {
    replaced.mockRestore();
  }
});
