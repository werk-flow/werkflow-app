// Rule test: scripts page GitHub lists, bound response bodies and use unique cursors.
// check:changed scans scripts/**/*.ts ops/**/*.ts app/**/*.{ts,tsx} components/**/*.{ts,tsx} hooks/**/*.{ts,tsx} lib/**/*.ts packages/**/*.ts
import { expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cursorReadBounds } from './cursor-read-bounds';
import { listProductSources, repositoryRoot } from './product-sources';
import { scriptReadBounds } from './script-read-bounds';

function scriptSources(): string[] {
  return ['scripts', 'ops'].flatMap((root) =>
    existsSync(resolve(repositoryRoot, root))
      ? readdirSync(resolve(repositoryRoot, root), { recursive: true, encoding: 'utf8' })
          .filter((name) => /\.tsx?$/.test(name) && !/\.(?:test|spec)\.tsx?$/.test(name))
          .map((name) => `${root}/${name}`)
      : [],
  );
}

test('script API reads page lists and enforce response byte limits', () => {
  const findings = scriptSources().flatMap((file) =>
    scriptReadBounds(file, readFileSync(resolve(repositoryRoot, file), 'utf8')).map(
      ({ line, fix }) => `${file}:${line}: ${fix}`,
    ),
  );
  expect(findings).toEqual([]);
});

test('page cursors include the unique tie-breaker in their boundary', () => {
  const findings = [...listProductSources(), ...scriptSources()].flatMap((file) => {
    const text = readFileSync(resolve(repositoryRoot, file), 'utf8');
    const reads = text.includes('.from(') ? cursorReadBounds(file, text) : [];
    return reads.map(({ line, fix }) => `${file}:${line}: ${fix}`);
  });
  expect(findings).toEqual([]);
});

test('GitHub collection reads need pagination even with per_page=100', () => {
  for (const command of [
    `gh('api', 'repos/{owner}/{repo}/pulls?per_page=100')`,
    `execFileSync('gh', ['api', path])`,
    `Bun.spawn(['gh', 'api', 'repos/a/b/actions/runs'])`,
    'const api = (...args) => read("gh", ["api", ...args]); api(`repos/a/b/issues/${issue}/comments`)',
    `execSync('gh api repos/a/b/branches')`,
    `Bun.spawn(['gh', 'api', 'repos/a/b/contributors'])`,
    `gh('api', 'repos/a/b/forks')`,
    `gh('api', 'users/a/followers')`,
    `gh('api', 'repos/a/b/pulls/3')`,
    `gh('api', 'repos/a/b/issues', '--paginate=false')`,
    `gh('api', '--method=GET', '-f', 'per_page=100', 'repos/a/b/issues')`,
    `gh('api', '-XGET', '-fper_page=100', 'repos/a/b/issues')`,
  ])
    expect(scriptReadBounds('scripts/probe.ts', command)).toHaveLength(1);
  for (const command of [
    `gh('api', '--paginate', 'repos/a/b/pulls')`,
    `gh('api', '--paginate', 'repos/a/b/pulls/3')`,
    `gh('api', '--paginate', 'repos/a/b/actions/runs/3', '--jq', '.status')`,
    `gh('api', 'repos/a/b/issues/3/comments', '-f', 'body=ok')`,
    `gh('api', 'repos/a/b/pulls', '-X', 'POST')`,
    `gh('api', '--method=POST', '-f', 'title=ok', 'repos/a/b/issues')`,
    `gh('api', 'repos/a/b/issues', '--input', 'payload.json')`,
    `gh('api', 'repos/a/b/issues', '--input=payload.json')`,
    `gh('api', 'repos/a/b/issues', '--input', '-')`,
    `gh('api', '--method=GET', '-f', 'per_page=100', '--paginate=true', 'repos/a/b/issues')`,
  ])
    expect(scriptReadBounds('scripts/probe.ts', command)).toEqual([]);
});

test('body methods require a streaming limit rather than a post-read length check', () => {
  for (const method of ['json', 'text', 'arrayBuffer', 'bytes', 'blob', 'formData']) {
    expect(
      scriptReadBounds(
        'scripts/probe.ts',
        `const body = await (await fetch(url)).${method}(); if (body.length > MAX) throw Error();`,
      ),
    ).toHaveLength(1);
  }
  expect(scriptReadBounds('scripts/probe.ts', `response.body.getReader()`)).toHaveLength(1);
  for (const statement of [
    `import { z } from '@/lib/zod'; const validator = z.json();`,
    `import { z as schema } from 'zod'; const validator = schema.json();`,
    `import * as schema from 'zod'; const validator = schema.json();`,
    `import * as schema from 'zod'; const validator = schema.z.json();`,
    `import * as schema from 'zod'; const validator = schema.default.json();`,
    `import { default as schema } from 'zod'; const validator = schema.json();`,
  ])
    expect(scriptReadBounds('scripts/probe.ts', statement)).toEqual([]);
  expect(scriptReadBounds('scripts/probe.ts', `readLimitedJson(await fetch(url), 1024)`)).toEqual([]);
  expect(
    scriptReadBounds('scripts/probe.ts', `await Bun.stdin.text(); await Bun.file(path).text();`),
  ).toEqual([]);
});

// Minimal source fixture from the pre-fix thread page: the extra id order did
// not repair a boundary that discarded all remaining rows at the same instant.
const TIED_THREAD_CURSOR = `
let query = supabase
  .from('ai_threads')
  .select('id, title, updated_at')
  .eq('organization_id', orgId)
  .eq('user_id', userId);
if (parsed.data.before) query = query.lt('updated_at', parsed.data.before);
const { data, error } = await query
  .order('updated_at', { ascending: false })
  .order('id')
  .limit(THREAD_PAGE_SIZE + 1);
`;

test('the real tied-thread scalar cursor fails despite its id order', () => {
  expect(
    cursorReadBounds(
      'lib/probe.ts',
      `db.from('ai_thread_items').select('*').eq('thread_id', id).lt('sequence', before).order('sequence').limit(40)`,
    ),
  ).toEqual([]);
  expect(cursorReadBounds('lib/ai/thread-reads.ts', TIED_THREAD_CURSOR)).toHaveLength(1);
  const composite = TIED_THREAD_CURSOR.replace(
    "query.lt('updated_at', parsed.data.before)",
    'query.or(`updated_at.lt.${before.updatedAt},and(updated_at.eq.${before.updatedAt},id.gt.${before.id})`)',
  );
  expect(cursorReadBounds('lib/ai/thread-reads.ts', composite)).toEqual([]);
  expect(
    cursorReadBounds(
      'scripts/probe.ts',
      `db.from('rows').select('*').gt('id', after).order('id').limit(100)`,
    ),
  ).toEqual([]);
  expect(
    cursorReadBounds(
      'scripts/probe.ts',
      `db.from('rows').select('*').gt('sequence', before).order('sequence').limit(100)`,
    ),
  ).toHaveLength(1);
});

test('generic scalar filters cannot skip ties and conditional scope does not prove uniqueness', () => {
  expect(
    cursorReadBounds(
      'lib/probe.ts',
      `let q = db.from('ai_thread_items').select('*'); await q.lt('sequence', before).order('sequence').limit(40).filter('thread_id', 'eq', threadId);`,
    ),
  ).toEqual([]);
  expect(
    cursorReadBounds(
      'lib/probe.ts',
      `let q = db.from('ai_thread_items').select('*'); await q.lt('sequence', before).order('sequence').limit(40).eq('thread_id', threadId);`,
    ),
  ).toEqual([]);
  for (const query of [
    `db.from('rows').select('*').filter('created_at', 'lt', before).order('created_at').limit(50)`,
    `let q = db.from('ai_thread_items').select('*'); if (threadId) q = q.eq('thread_id', threadId); q.lt('sequence', before).order('sequence').limit(40);`,
  ])
    expect(cursorReadBounds('lib/probe.ts', query)).toHaveLength(1);
  expect(
    cursorReadBounds(
      'lib/probe.ts',
      `let q = db.from('ai_thread_items').select('*'); q.eq('thread_id', threadId).lt('sequence', before).order('sequence').limit(40);`,
    ),
  ).toEqual([]);
});

test('GET request bodies name the usable query-field fix, not an incompatible input/pagination pair', () => {
  const findings = scriptReadBounds(
    'scripts/probe.ts',
    `gh('api', 'repos/a/b/issues', '--method=GET', '--input=payload.json')`,
  );
  expect(findings).toHaveLength(1);
  expect(findings[0]?.fix).toContain('--field');
  expect(
    scriptReadBounds(
      'scripts/probe.ts',
      `gh('api', 'repos/a/b/issues', '--method=GET', '--field', 'state=open', '--paginate')`,
    ),
  ).toEqual([]);
});
