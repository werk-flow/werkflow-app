import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { CALL_REASON_ROOTS, callReasons, reasonComments } from './call-reasons';
import { productSourceRoot } from './product-source-root';
import { repositoryRoot } from './product-sources';
import { lineComments } from './source-comments';

// check:changed scans **/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}
// Rule test: a reason stands only in a file its rule reads (call-reasons.ts).
// The rule's own scan refuses an unused reason there. Anywhere else a reason
// would excuse nothing, and nobody would notice.

type SourceText = { file: string; text: string };

const parsed = ({ file, text }: SourceText): ts.SourceFile =>
  ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);

const RULES = Object.entries(CALL_REASON_ROOTS);

/** The `file:line` of every reason, as its rule would read it, in a file that rule never reads. */
const outsideTheirScan = (sources: readonly SourceText[]): string[] =>
  sources.flatMap((source) => {
    const comments = lineComments(parsed(source));
    const root = productSourceRoot(source.file);
    return RULES.filter(([, roots]) => !roots.some((read) => read === root)).flatMap(([rule]) =>
      reasonComments(comments, rule).map(({ line }) => `${source.file}:${line + 1} ${rule}`),
    );
  });

test('no reason stands in a file its rule never reads', () => {
  const extensions = ['ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs'].map((name) => `*.${name}`);
  const search = Bun.spawnSync(
    ['git', 'grep', '--untracked', '-lE', `(${RULES.map(([rule]) => rule).join('|')}):`, '--', ...extensions],
    { cwd: repositoryRoot },
  );
  const files = search.stdout.toString().split('\n').filter(Boolean);
  // An empty answer is a broken search, not a clean repository.
  expect(files.length, search.stderr.toString()).toBeGreaterThan(0);
  const sources = files.map((file) => ({ file, text: readFileSync(resolve(repositoryRoot, file), 'utf8') }));
  expect(outsideTheirScan(sources), 'The rule never reads this file; remove the comment.').toEqual([]);
});

test('a reason in a component, a test helper or a script is refused by its rule', () => {
  const write = '// separate-writes: independent — each write is complete without the other\nact();';
  const read = '//  unpaged-read: capped — the save function refuses more than 200 rows\nread();';
  expect(
    outsideTheirScan([
      { file: 'lib/jobs/actions.ts', text: write },
      { file: 'components/jobs/list.tsx', text: `${read}\n${write}` },
      { file: 'tests/audit/support/steps.ts', text: read },
      { file: 'lib/testing/fixtures/world.ts', text: write },
      { file: 'scripts/report.mts', text: read },
      { file: 'scripts/rules.ts', text: `const example = \`\n${read}\`;` },
    ]),
  ).toEqual([
    'components/jobs/list.tsx:3 separate-writes',
    'tests/audit/support/steps.ts:1 unpaged-read',
    'lib/testing/fixtures/world.ts:1 separate-writes',
    'scripts/report.mts:1 unpaged-read',
  ]);
});

test('an empty set of reasons excuses nothing', () => {
  const source = ts.createSourceFile(
    'lib/probe.ts',
    '// separate-writes: independent — each write is complete without the other\nact();',
    ts.ScriptTarget.Latest,
    true,
  );
  const [statement] = source.statements;
  if (!statement) throw new Error('the probe has one statement');
  expect(callReasons(source, 'separate-writes', {}).problemAt(statement)).toContain('unknown');
});
