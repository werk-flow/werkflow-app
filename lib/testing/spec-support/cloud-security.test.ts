// check:changed scans supabase/tests/{security_boundaries,realtime_deletions}.sql
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CLOUD_SECURITY_QUERY, getDevSecurityProblems } from './cloud-security';

async function withResponse(response: Response): Promise<string[]> {
  const previous = process.env.SUPABASE_ACCESS_TOKEN;
  process.env.SUPABASE_ACCESS_TOKEN = 'synthetic-metadata-token';
  try {
    const request = Object.assign(
      async (url: URL | RequestInfo, init?: RequestInit): Promise<Response> => {
        expect(String(url)).toBe(
          'https://api.supabase.com/v1/projects/mbkkzuqjbdvzelqvuzcn/database/query/read-only',
        );
        expect(init?.redirect).toBe('error');
        expect(JSON.parse(String(init?.body)).query).toBe(CLOUD_SECURITY_QUERY);
        return response;
      },
      { preconnect: fetch.preconnect },
    );
    return await getDevSecurityProblems(request);
  } finally {
    if (previous === undefined) delete process.env.SUPABASE_ACCESS_TOKEN;
    else process.env.SUPABASE_ACCESS_TOKEN = previous;
  }
}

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
  await expect(withResponse(Response.json({ result: [] }, { status: 201 }))).rejects.toThrow();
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
