import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { fetch as nativeFetch } from 'bun';
import type { OmdLogin, OmdWholesaler } from '@/lib/inventory/omd/client';

type RecordedRequest = {
  path: string;
  authorization: string | null;
  form: URLSearchParams;
  query: URLSearchParams;
  stall: 'token' | 'product' | 'body' | null;
};

type BodyGate = { started: PromiseWithResolvers<void>; finish: PromiseWithResolvers<void> };

async function answerOmdRequest(
  request: IncomingMessage,
  response: ServerResponse,
  requests: RecordedRequest[],
  bodyGate: BodyGate,
): Promise<void> {
  const url = new URL(request.url ?? '/', 'http://127.0.0.1');
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  const form = new URLSearchParams(Buffer.concat(chunks).toString());
  const recorded: RecordedRequest = {
    path: url.pathname,
    authorization: request.headers.authorization ?? null,
    form,
    query: url.searchParams,
    stall: null,
  };
  requests.push(recorded);
  const scenario = url.pathname === '/token' ? form.get('username') : url.searchParams.get('supplierPid');
  if (scenario === 'slow') {
    recorded.stall = url.pathname === '/token' ? 'token' : 'product';
    return; // The client's own deadline closes this request.
  }
  if (scenario === 'redirect') {
    response.writeHead(302, { Location: '/leaked' }).end();
    return;
  }
  if (scenario === 'oversized') {
    // Multiple writes send a chunked body, with no Content-Length to trust.
    response.writeHead(200, { 'Content-Type': 'application/json' });
    for (let part = 0; part < 17; part++) response.write(' '.repeat(65536));
    response.end();
    return;
  }
  if (/^status-\d+$/.test(scenario ?? '')) {
    response.writeHead(Number(scenario?.slice(7)), { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ supplierPid: 'NACHFOLGER', secret: 'provider-body-must-stay-private' }));
    return;
  }
  response.setHeader('Content-Type', 'application/json');
  if (url.pathname === '/token') {
    if (scenario === 'invalid-token') {
      response.end(JSON.stringify({ access_token: 'unsafe\nheader', token_type: 'Bearer' }));
      return;
    }
    const valid =
      request.method === 'POST' &&
      form.get('grant_type') === 'password' &&
      form.get('password') === 'invented-password' &&
      form.get('client_id') === 'invented-client' &&
      form.get('scope') === 'openMasterdata';
    response.statusCode = valid ? 200 : 401;
    response.end(
      JSON.stringify(
        valid ? { access_token: 'invented-token', token_type: 'Bearer' } : { error: 'invented-login' },
      ),
    );
    return;
  }
  if (
    url.pathname !== '/product/bySupplierPID' ||
    request.method !== 'GET' ||
    request.headers.authorization !== 'Bearer invented-token' ||
    url.searchParams.get('datapackage') !== 'basic|prices|descriptions'
  ) {
    response.writeHead(400).end();
    return;
  }
  if (scenario === 'slow-body') {
    response.flushHeaders();
    recorded.stall = 'body';
    return;
  }
  await sendProduct(response, scenario, bodyGate);
}

async function sendProduct(
  response: ServerResponse,
  scenario: string | null,
  bodyGate: BodyGate,
): Promise<void> {
  if (scenario === 'empty') {
    response.end();
    return;
  }
  if (scenario === 'malformed') {
    response.end('{');
    return;
  }
  const price = {
    value: scenario === 'rounding' ? '123.455' : '123.45',
    currency: 'EUR',
    basis: 100,
    quantityUnit: scenario === 'unit' ? 'DZN' : 'MTR',
  };
  const bytes = Buffer.from(
    JSON.stringify({
      supplierPid:
        scenario === 'mismatch' ? 'OTHER-ARTICLE' : scenario === 'padded-reply' ? `${scenario} ` : scenario,
      gtin: '0000000000017',
      basic: {
        productShortDescr: 'Kupferrohr 15 mm',
        priceOnDemand: scenario === 'on-request',
        mainCommodityGroupId: '012',
        commodityGroupId: '01234',
        matchcode: 'KUPFER',
      },
      descriptions: { shorttext1: 'Kupferrohr 15 mm', shorttext2: 'für Testanlagen' },
      prices:
        scenario === 'no-price'
          ? {}
          : {
              ...(scenario === 'list' ? {} : { netPrice: price }),
              listPrice: { ...price, value: '150.00' },
            },
      futureField: { ignored: true },
    }),
  );
  if (scenario !== 'chunked') {
    response.end(bytes);
    return;
  }
  // Split inside a UTF-8 character, and let the test release the remaining bytes.
  const split = bytes.indexOf(Buffer.from('ü')) + 1;
  response.write(bytes.subarray(0, split));
  bodyGate.started.resolve();
  await bodyGate.finish.promise;
  response.end(bytes.subarray(split));
}

/** Local, synthetic OMD. node:http can emit the standard's nonstandard 950-series statuses. */
export async function startOmdStandIn(): Promise<{
  wholesaler: OmdWholesaler;
  login: OmdLogin;
  transport: typeof fetch;
  bodyStarted: Promise<void>;
  finishBody: () => void;
  requests: RecordedRequest[];
  close: () => Promise<void>;
}> {
  const requests: RecordedRequest[] = [];
  const bodyGate: BodyGate = {
    started: Promise.withResolvers<void>(),
    finish: Promise.withResolvers<void>(),
  };
  const server = createServer((request, response) => answerOmdRequest(request, response, requests, bodyGate));
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('OMD stand-in has no TCP address.');
  const origin = `http://127.0.0.1:${address.port}`;
  return {
    wholesaler: {
      key: 'nordrohr',
      omd: {
        tokenUrl: `${origin}/token`,
        productUrl: `${origin}/product`,
        release: '1.1.0',
        packageEncoding: 'joined',
        loginVariant: 'user_name',
        scope: 'openMasterdata',
      },
    },
    login: {
      userName: 'sonnenberg',
      password: 'invented-password',
      clientId: 'invented-client',
      customerNumber: '40711',
    },
    requests,
    transport: nativeFetch,
    bodyStarted: bodyGate.started.promise,
    finishBody: bodyGate.finish.resolve,
    close: () =>
      new Promise<void>((resolve, reject) => {
        bodyGate.finish.resolve();
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      }),
  };
}
