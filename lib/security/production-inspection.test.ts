// Rule test: `bun run prod:inspect` reads PROD's structure, never a table row.
// check:changed scans scripts/inspect-production.ts
import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  CATALOG_QUERY,
  LEDGER_QUERY,
  PROD_DENIED,
  catalogDrift,
  catalogRowsSchema,
  failureMessage,
  ledgerFindings,
  ledgerRowsSchema,
  projectTokens,
  readProject,
} from './production-inspection';

// Bun 1.4 supplies scalar functions; the pinned Bun 1.3 declarations do not yet expose them.
declare module 'bun:sqlite' {
  interface Database {
    function(name: string, callback: (...values: unknown[]) => string): this;
  }
}

/** Every relation a query reads after `from` or `join`, function calls and subqueries aside. */
function relationsRead(query: string): string[] {
  const ctes = new Set([...query.matchAll(/(?:with|,)\s+([a-z_]+)\s+as\s+\(/g)].map((match) => match[1]));
  return [...query.matchAll(/\b(?:from|join)\s+([a-z_][a-z_.]*)\b(?!\s*\()/g)]
    .map((match) => match[1] ?? '')
    .filter((relation) => !ctes.has(relation));
}

test('the catalog query reads only system catalogs', () => {
  const relations = relationsRead(CATALOG_QUERY);
  expect(relations.length).toBeGreaterThan(0);
  for (const relation of relations) expect(relation).toMatch(/^pg_catalog\.pg_[a-z_]+$/);
});

test('the catalog compares the Realtime publication operations', () => {
  // Raw DELETE and TRUNCATE publication bypass Realtime RLS (docs/technical/security.md, Realtime).
  for (const flag of ['pubinsert', 'pubupdate', 'pubdelete', 'pubtruncate'])
    expect(CATALOG_QUERY).toContain(`p.${flag}`);
});

test('the ledger query reads only the migration versions', () => {
  expect(relationsRead(LEDGER_QUERY)).toEqual(['supabase_migrations.schema_migrations']);
  expect(LEDGER_QUERY).toStartWith('select version from ');
});

test('the inspection reads through the read-only query endpoint only', () => {
  const script = readFileSync(resolve(import.meta.dir, '../../scripts/inspect-production.ts'), 'utf8');
  expect([...script.matchAll(/database\/query[\w/-]*/g)].map((match) => match[0])).toEqual([
    'database/query/read-only',
  ]);
});

test('drift names each object that is missing or differs, never its definition', () => {
  const dev = [
    { kind: 'function', name: 'public.a()', hash: '1' },
    { kind: 'function', name: 'public.b()', hash: '2' },
    { kind: 'policy', name: 'public.jobs.read', hash: '3' },
  ];
  const prod = [
    { kind: 'function', name: 'public.a()', hash: '1' },
    { kind: 'function', name: 'public.b()', hash: 'changed' },
    { kind: 'index', name: 'public.jobs_idx', hash: '4' },
  ];
  expect(catalogDrift(dev, prod)).toEqual([
    'function public.b(): differs',
    'index public.jobs_idx: only on PROD',
    'policy public.jobs.read: only on staging',
  ]);
  expect(catalogDrift(dev, dev)).toEqual([]);
});

// Evaluate the query's SQL projection on synthetic definitions. SQLite supplies the shared
// replace/concatenation operations; PostgreSQL's chr and md5 have matching local functions.
function definitionDrift(kind: string, dev: string, prod: string): string[] {
  using database = new Database(':memory:');
  database.function('chr', (code) => String.fromCharCode(Number(code)));
  database.function('md5', (value) => createHash('md5').update(String(value)).digest('hex'));
  const projection = CATALOG_QUERY.slice(
    CATALOG_QUERY.indexOf('select kind, name,'),
    CATALOG_QUERY.indexOf('from (') + 'from ('.length,
  );
  // Supply both names for the pre-fix hash projection, so reverting normalization exposes drift.
  const query = `${projection}select ? as kind, 'public.example' as name, ? as definition,
    md5(?) as hash) objects order by kind, name`;
  const rows = (definition: string) =>
    catalogRowsSchema.parse(database.query(query).all(kind, definition, definition));
  return catalogDrift(rows(dev), rows(prod));
}

test('catalog function bodies with CRLF or lone CR line endings match LF', () => {
  for (const newline of ['\r\n', '\r']) {
    expect(
      definitionDrift('function', `begin${newline}  select 1;${newline}end`, 'begin\n  select 1;\nend'),
    ).toEqual([]);
  }
});

test('catalog function bodies still report a one-character change', () => {
  expect(definitionDrift('function', 'begin\r\n  select 1;\r\nend', 'begin\n  select 2;\nend')).toEqual([
    'function public.example: differs',
  ]);
});

test('catalog view and policy definitions with CRLF line endings match LF', () => {
  for (const kind of ['relation', 'policy']) {
    expect(definitionDrift(kind, 'select\r\n  true', 'select\n  true')).toEqual([]);
  }
});

test('catalog comparison preserves whitespace other than line endings', () => {
  expect(definitionDrift('function', 'select  1;\r\n', 'select 1;\n')).toEqual([
    'function public.example: differs',
  ]);
});

test('the ledger lists pending versions and refuses versions no committed file holds', () => {
  expect(ledgerFindings({ committed: ['1', '2', '3'], prod: ['1'], dev: ['1', '2'] })).toEqual({
    pending: ['2', '3'],
    problems: [],
    matchesDev: false,
  });
  expect(ledgerFindings({ committed: ['1'], prod: ['1', '9', '9'], dev: ['1', '9'] })).toEqual({
    pending: [],
    problems: [
      'PROD holds versions no committed migration has: 9. Run from an up-to-date main.',
      'PROD holds duplicate versions: 9.',
    ],
    matchesDev: true,
  });
});

test('a failed read reports its path and status, never the response content', async () => {
  const secret = 'SECRET_ROW_VALUE';
  const read = (fetcher: () => Promise<Response>) =>
    readProject({
      ref: 'ref',
      path: 'database/query/read-only',
      token: 't',
      schema: ledgerRowsSchema,
      fetcher,
    }).then(() => 'passed', failureMessage);
  const outcomes = await Promise.all([
    read(async () => new Response(`{"rows": "${secret}`, { status: 201 })),
    read(async () => new Response(JSON.stringify([{ value: secret }]), { status: 201 })),
    read(async () => new Response(secret, { status: 400 })),
    read(async () => {
      throw new Error(secret);
    }),
  ]);
  expect(outcomes).toEqual([
    'database/query/read-only returned no JSON.',
    'database/query/read-only returned an unexpected shape.',
    'database/query/read-only returned HTTP 400.',
    'database/query/read-only: the request failed.',
  ]);
  expect(failureMessage(new Error(secret))).not.toContain(secret);
});

test('a PROD call the token may not make names the inspection job; other failures do not', async () => {
  const read = (status: number) =>
    readProject({
      ref: 'ref',
      path: 'advisors/security',
      token: 't',
      schema: ledgerRowsSchema,
      denied: PROD_DENIED,
      fetcher: async () => new Response('denied', { status }),
    }).then(() => 'passed', failureMessage);
  expect(await Promise.all([read(401), read(403), read(500)])).toEqual([
    `advisors/security returned HTTP 401. ${PROD_DENIED}`,
    `advisors/security returned HTTP 403. ${PROD_DENIED}`,
    'advisors/security returned HTTP 500.',
  ]);
  expect(PROD_DENIED).toContain('gh workflow run prod-inspect.yml');
});

test('a run needs the PROD token and the staging token, and says which one is missing', () => {
  const tokens = (env: Record<string, string | undefined>) => {
    try {
      return projectTokens(env);
    } catch (error) {
      return failureMessage(error);
    }
  };
  expect(tokens({ PROD_INSPECT_SUPABASE_TOKEN: 'p', SUPABASE_ACCESS_TOKEN: 'd' })).toEqual({
    production: 'p',
    dev: 'd',
  });
  expect(tokens({ SUPABASE_ACCESS_TOKEN: 'd' })).toStartWith(
    'PROD_INSPECT_SUPABASE_TOKEN is not set. PROD is read only by the PROD inspection job',
  );
  expect(tokens({ PROD_INSPECT_SUPABASE_TOKEN: 'p' })).toBe(
    'SUPABASE_ACCESS_TOKEN, the staging token, is not set.',
  );
});
