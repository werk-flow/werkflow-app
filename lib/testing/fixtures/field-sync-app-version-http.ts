// The minimum app version on every real handler under app/api/field-sync/v1/.
// The files are walked, never listed, so a new route without the gate fails.
// No request here carries a valid identity: a request the gate lets through
// ends at the identity check with 401, and a 426 shows that the gate ran first
// and that no version replaces an identity.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { APP_HEADERS } from '@werkflow/contracts/app-headers';
import appConfig from '../../../apps/mobile/app.config';
import { installActionWorld } from './action-boundary-world';

installActionWorld({});

const MINIMUM = { android: '0.1.0', ios: '0.1.0' };
const BELOW = '0.0.99';
const ROUTES = 'app/api/field-sync/v1/';
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];

type Handler = (request: Request, route: { params: Promise<Record<string, string>> }) => Promise<Response>;

function isHandler(value: unknown): value is Handler {
  return typeof value === 'function';
}

function named(platform: string, version: string): Record<string, string> {
  return { [APP_HEADERS.platform]: platform, [APP_HEADERS.version]: version };
}

async function answer(method: string, handler: Handler, headers: Record<string, string>) {
  const request = new Request('http://localhost/api/field-sync/v1/probe', {
    method,
    headers: { authorization: 'Bearer unknown', ...headers },
  });
  const response = await handler(request, { params: Promise.resolve({}) });
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  const body: unknown = await response.json();
  return { status: response.status, body };
}

const refused = { status: 426, body: { outcome: 'retry', code: 'update_required' } };
const passed = { status: 401, body: { outcome: 'retry', code: 'unauthenticated' } };

const appVersion = appConfig({
  config: {},
  projectRoot: '',
  staticConfigPath: null,
  packageJsonPath: null,
}).version;
assert.ok(appVersion, 'the phone app names its version');

const passing: Array<[string, Record<string, string>]> = [
  ['no header, as the web sends', {}],
  ['a version without a platform', { [APP_HEADERS.version]: BELOW }],
  ['a platform without a version', { [APP_HEADERS.platform]: 'android' }],
  ['an unknown platform', named('windows', BELOW)],
  ['an inherited property name as platform', named('constructor', BELOW)],
];
for (const [platform, minimum] of Object.entries(MINIMUM)) {
  passing.push([`${platform} at the minimum`, named(platform, minimum)]);
  passing.push([`${platform} above the minimum`, named(platform, '0.1.1')]);
  passing.push([`${platform} compared as numbers, not as text`, named(platform, '0.10.0')]);
  passing.push([`${platform} a major version above`, named(platform, '1.0.0')]);
  passing.push([`${platform} as this repository builds it`, named(platform, appVersion)]);
  for (const unreadable of ['', '0', '0.0', '0.0.9-beta', 'v0.0.9', '0.0.9, 0.0.9', '-1.0.0'])
    passing.push([`${platform} with the unreadable version "${unreadable}"`, named(platform, unreadable)]);
}

let handlers = 0;
const root = resolve(import.meta.dir, '../../..');
for (const file of new Bun.Glob(`${ROUTES}**/route.{ts,tsx,js,jsx,mjs}`).scanSync({ cwd: root })) {
  const route: unknown = await import(resolve(root, file));
  assert.ok(typeof route === 'object' && route !== null);
  const exported = new Map<string, unknown>(Object.entries(route));
  const methods = METHODS.filter((method) => exported.has(method));
  assert.ok(methods.length > 0, `${file} exports a handler`);
  for (const method of methods) {
    const handler = exported.get(method);
    assert.ok(isHandler(handler), `${file} ${method} is a handler`);
    handlers += 1;
    for (const platform of Object.keys(MINIMUM))
      assert.deepEqual(
        await answer(method, handler, named(platform, BELOW)),
        refused,
        `${file} ${method} answers ${platform} below the minimum before anything else`,
      );
    for (const [what, headers] of passing)
      assert.deepEqual(await answer(method, handler, headers), passed, `${file} ${method}: ${what}`);
  }
  // A HEAD answer has no body for the code. Next derives it from the gated GET; one of its own only says 405.
  if (exported.has('HEAD')) {
    const handler = exported.get('HEAD');
    assert.ok(isHandler(handler), `${file} HEAD is a handler`);
    const head = await handler(new Request('http://localhost/', { method: 'HEAD' }), {
      params: Promise.resolve({}),
    });
    assert.equal(head.status, 405, `${file} HEAD answers nothing but 405`);
  }
}
assert.ok(handlers > 0, `no handler found under ${ROUTES}`);
