// check:changed scans supabase/tests/{security_boundaries,realtime_deletions}.sql
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CLOUD_SECURITY_QUERY, getDevSecurityProblems } from './cloud-security';

const TOKEN = 'synthetic-metadata-token';

/** Answers DEV's read-only endpoint with `answer`, after it checked the one request the check may send. */
function devAnswers(answer: () => Response | Promise<Response>): typeof fetch {
  return Object.assign(
    async (url: URL | RequestInfo, init?: RequestInit): Promise<Response> => {
      expect(String(url)).toBe(
        'https://api.supabase.com/v1/projects/mbkkzuqjbdvzelqvuzcn/database/query/read-only',
      );
      expect(init?.redirect).toBe('error');
      expect(new Headers(init?.headers).get('Authorization')).toBe(`Bearer ${TOKEN}`);
      expect(JSON.parse(String(init?.body)).query).toBe(CLOUD_SECURITY_QUERY);
      return answer();
    },
    { preconnect: fetch.preconnect },
  );
}

const withResponse = (response: Response) =>
  getDevSecurityProblems(
    TOKEN,
    devAnswers(() => response),
  );

test('cloud grant drift is returned as a failure, not discarded by a local catalog check', async () => {
  expect(
    await withResponse(Response.json([{ problem: 'public.unsafe: client definer grant' }], { status: 201 })),
  ).toEqual(['public.unsafe: client definer grant']);
  expect(await withResponse(Response.json([], { status: 201 }))).toEqual([]);
});

test('unavailable or malformed provider evidence cannot be interpreted as clean grants', async () => {
  await expect(withResponse(new Response('sensitive provider body', { status: 503 }))).rejects.toThrow(
    'DEV security metadata query returned HTTP 503.',
  );
  for (const malformed of [{ result: [] }, null, [{}], [{ problem: null }], ['problem']])
    await expect(withResponse(Response.json(malformed, { status: 201 }))).rejects.toThrow(
      'DEV security metadata query returned no list of problems.',
    );
});

test('an answer that never arrives fails by its name only, never with the token or the body', async () => {
  const refused = devAnswers(() => {
    throw new TypeError(`Header 'Authorization' has invalid value: 'Bearer ${TOKEN}'`);
  });
  await expect(getDevSecurityProblems(TOKEN, refused)).rejects.toThrow(
    /^DEV security metadata query got no answer \(TypeError\)\.$/,
  );
  await expect(withResponse(new Response('sensitive provider body', { status: 201 }))).rejects.toThrow(
    /^DEV security metadata query got no answer \(SyntaxError\)\.$/,
  );
});

test('the cloud query excepts the same public functions from the client grant rule as sql:security', () => {
  const local = readFileSync(
    join(import.meta.dir, '../../../supabase/tests/security_boundaries.sql'),
    'utf8',
  );
  const rule = local.slice(
    local.indexOf('-- No function in the exposed schema is executable by a client role'),
  );
  const reviewed = rule.slice(rule.indexOf('array['), rule.indexOf('];'));
  const listed = [...reviewed.matchAll(/'([^']+\))'/g)].map(([, signature]) => `public.${signature}`);
  const cloudRule = CLOUD_SECURITY_QUERY.slice(0, CLOUD_SECURITY_QUERY.indexOf('union all'));
  const excepted = [...cloudRule.matchAll(/to_regprocedure\('([^']+)'\)/g)].map(([, signature]) => signature);
  expect(listed.length).toBeGreaterThan(0);
  expect(excepted.sort()).toEqual(listed.sort());
});

test('the cloud query excepts the same published tables from the deletion notice as sql:realtime', () => {
  const local = readFileSync(join(import.meta.dir, '../../../supabase/tests/realtime_deletions.sql'), 'utf8');
  const tables = (query: string) => {
    // Only quoted names between commas: any other entry empties the match and fails the test.
    const [, listed = ''] =
      /not \(\w+\.schemaname='public' and \w+\.tablename in \(('\w+'(?:,\s*'\w+')*)\)\)/.exec(query) ?? [];
    return [...listed.matchAll(/'([^']+)'/g)].map(([, table]) => table).sort();
  };
  expect(tables(local)).toContain('realtime_deletions');
  expect(tables(CLOUD_SECURITY_QUERY)).toEqual(tables(local));
});
