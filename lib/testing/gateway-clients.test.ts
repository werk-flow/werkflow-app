import { describe, expect, test } from 'bun:test';

import { clientReachedGateway, gatewayClientToken, ownGatewayRequests } from './gateway-clients';

const APP = 'http://localhost:29884';
const CHROME =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.7922.34 Safari/537.36';
const line = (request: string, referer: string, userAgent: string, status = 200): string =>
  `172.18.0.1 - - [19/Dec/2026:07:23:28 +0000] "${request} HTTP/1.1" ${status} 302 "${referer}" "${userAgent}"`;

// The shapes of one office cold start's window on a machine where another checkout ran its tests.
const ownServer = line(
  'GET /rest/v1/jobs?select=id&organization_id=eq.11111111-1111-4111-8111-111111111111',
  '-',
  'node werkflow-lab-server-29884',
);
const ownStorage = line(
  'HEAD /storage/v1/s3/werkflow-documents-local/a.pdf',
  '-',
  'aws-sdk-js/3.1101.0 ua/2.1 os/linux lang/js md/nodejs#22.23.5 app/werkflow-lab-server-29884',
);
const ownBrowser = line(
  'GET /rest/v1/organization_members?select=organization_id',
  'http://localhost:29884/',
  `${CHROME} werkflow-lab-browser-29884`,
);
const ownSocket = line(
  'GET /realtime/v1/websocket?apikey=k&vsn=1.0.0',
  '-',
  `${CHROME} werkflow-lab-browser-29884`,
  101,
);
const otherServer = line('GET /rest/v1/profiles?select=id', '-', 'node werkflow-lab-server-29886');
const otherBrowser = line(
  'OPTIONS /functions/v1/send-invite-email',
  'http://localhost:29886/',
  `${CHROME} werkflow-lab-browser-29886`,
);
const otherTeardown = line(
  'DELETE /auth/v1/admin/users/22222222-2222-4222-8222-222222222222',
  '-',
  'Bun/1.4.4',
);
const untaggedServer = line('GET /auth/v1/settings', '-', 'node');
const edgeRuntime = line('GET /rest/v1/organization_settings?select=id', '-', 'Deno/2.1.4');
const bufferedWarning =
  '2026/12/19 07:23:16 [warn] 3563427#0: *6550869 a client request body is buffered to a temporary file, client: 172.18.0.1, server: , request: "POST /rest/v1/rpc/save HTTP/1.1", host: "127.0.0.1:54321"';
const marker = line('GET /rest/v1/?lab_marker=lab.office.cold-start-start-1', '-', 'node');

describe('the gateway requests of one checkout', () => {
  test('counts its own server, storage client, browser and socket, and no other client', () => {
    const window = ownGatewayRequests(
      [
        marker,
        ownServer,
        otherTeardown,
        ownStorage,
        untaggedServer,
        ownBrowser,
        otherServer,
        ownSocket,
        otherBrowser,
        edgeRuntime,
      ],
      APP,
    );
    expect(window.own).toEqual([
      'GET /rest/v1/jobs',
      'HEAD /storage/v1/s3/werkflow-documents-local/a.pdf',
      'GET /rest/v1/organization_members',
      'GET /realtime/v1/websocket',
    ]);
    // Another checkout's server and browser, a script's teardown, an untagged server, the edge runtime.
    expect(window.foreign).toBe(5);
  });

  test('a buffered-body warning that quotes a request again is no second request', () => {
    expect(ownGatewayRequests([ownServer, bufferedWarning], APP)).toEqual({
      own: ['GET /rest/v1/jobs'],
      foreign: 0,
    });
  });

  test('a port that starts with this one is another checkout', () => {
    const prefixed = line('GET /rest/v1/jobs', '-', 'node werkflow-lab-server-298840');
    expect(ownGatewayRequests([prefixed], APP)).toEqual({ own: [], foreign: 1 });
  });

  test('each client proves its token reached the gateway', () => {
    expect(clientReachedGateway([otherServer, ownBrowser], APP, 'browser')).toBe(true);
    expect(clientReachedGateway([otherServer, ownBrowser], APP, 'server')).toBe(false);
    expect(clientReachedGateway([untaggedServer, ownStorage], APP, 'server')).toBe(true);
  });

  test('a token names the client and the port, and an origin without a port has none', () => {
    expect(gatewayClientToken(APP, 'server')).toBe('werkflow-lab-server-29884');
    expect(() => gatewayClientToken('http://localhost', 'browser')).toThrow('names no port');
  });
});
