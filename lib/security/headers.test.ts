import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { getPathMatch } from 'next/dist/shared/lib/router/utils/path-match';
import {
  APP_HEADER_SOURCE,
  buildLaunchPathHeaders,
  buildSecurityHeaders,
  LAUNCH_PATH_REWRITE,
} from '../../next.config';

// Tier 2 pin for SI-020: the header set next.config.ts sends on every path.

const source = readFileSync(resolve(import.meta.dir, '../../next.config.ts'), 'utf8');
const environment = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
  R2_ACCOUNT_ID: 'account',
};

function headerMap(env: Record<string, string | undefined>): Map<string, string> {
  return new Map(buildSecurityHeaders(env).map(({ key, value }) => [key, value]));
}

test('next.config.ts sends the browser hardening headers on every path but the shop launch', () => {
  expect(source).toContain('{ source: APP_HEADER_SOURCE, headers: buildSecurityHeaders(process.env) }');
  const matchesApp = getPathMatch(APP_HEADER_SOURCE);
  for (const path of [
    '/',
    '/login',
    '/api/ids/warenkorb/token',
    '/api/ids/shop/',
    '/api/ids/shops',
    '/x/api/ids/shop',
  ]) {
    expect({ path, matched: matchesApp(path) !== false }).toEqual({ path, matched: true });
  }
  expect(matchesApp('/api/ids/shop')).toBe(false);
  const headers = headerMap(environment);
  expect(headers.get('X-Frame-Options')).toBe('DENY');
  expect(headers.get('X-Content-Type-Options')).toBe('nosniff');
  expect(headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
  expect(headers.get('Permissions-Policy')).toBe('camera=(self), microphone=(), geolocation=(), payment=()');
  expect(headers.get('Content-Security-Policy')).toContain("default-src 'self'");
  expect(headers.get('Content-Security-Policy-Report-Only')).toContain('report-uri /api/csp-report');
});

test('HSTS with subdomains is sent by the production deployment only', () => {
  expect(headerMap({ ...environment, VERCEL_ENV: 'production' }).get('Strict-Transport-Security')).toBe(
    'max-age=63072000; includeSubDomains',
  );
  for (const VERCEL_ENV of ['preview', 'development', undefined]) {
    // A local production build sets NODE_ENV=production without being the production deployment.
    expect(
      headerMap({ ...environment, NODE_ENV: 'production', VERCEL_ENV }).has('Strict-Transport-Security'),
    ).toBe(false);
  }
});

test('the build-identity header still rides only the login route', () => {
  expect(source).toContain("source: '/login', headers: [{ key: 'x-werkflow-build'");
});

test('the shop launch path keeps only the headers its launch page does not set itself', () => {
  expect(source).toContain("{ source: '/api/ids/shop', headers: buildLaunchPathHeaders(process.env) }");
  const production = { ...environment, VERCEL_ENV: 'production' };
  expect(buildLaunchPathHeaders(production).map(({ key }) => key)).toEqual([
    'Permissions-Policy',
    'Strict-Transport-Security',
  ]);
  expect(buildLaunchPathHeaders(environment).map(({ key }) => key)).toEqual(['Permissions-Policy']);
});

test('every casing of the launch path reaches the launch route, never a not-found page without headers', () => {
  // Next matches custom routes, headers and rewrites alike, ignoring letter case.
  const nextMatch = (source: string) => getPathMatch(source, { strict: true, sensitive: false });
  for (const path of ['/api/ids/shop', '/api/ids/SHOP', '/API/Ids/Shop']) {
    expect({ path, appHeaders: nextMatch(APP_HEADER_SOURCE)(path) !== false }).toEqual({
      path,
      appHeaders: false,
    });
    expect({ path, rewritten: nextMatch(LAUNCH_PATH_REWRITE.source)(path) !== false }).toEqual({
      path,
      rewritten: true,
    });
  }
  // The route lives at the lowercase path only.
  expect(LAUNCH_PATH_REWRITE.destination).toBe('/api/ids/shop');
  expect(source).toContain('beforeFiles: [LAUNCH_PATH_REWRITE]');
});
