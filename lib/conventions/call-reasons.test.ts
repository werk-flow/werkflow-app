import { expect, test } from 'bun:test';
import ts from 'typescript';
import { CALL_REASON_ROOTS, callReasons } from './call-reasons';
import { productSourceRoot } from './product-source-root';
import { repositoryRoot } from './product-sources';

// check:changed scans **/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}
// Rule test: a reason stands only in a file its rule reads (call-reasons.ts).
// The rule's own scan refuses an unused reason there. Anywhere else a reason
// would excuse nothing, and nobody would notice.

const RULES = Object.entries(CALL_REASON_ROOTS);

/** The `file:line:text` matches whose file the rule of their comment never reads. */
const outsideTheirScan = (matches: readonly string[]): string[] =>
  matches.filter((match) => {
    const [file = '', , ...text] = match.split(':');
    const comment = text.join(':').trim();
    const root = productSourceRoot(file);
    return RULES.some(
      ([rule, roots]) => comment.startsWith(`// ${rule}:`) && !roots.some((read) => read === root),
    );
  });

test('no reason stands in a file its rule never reads', () => {
  const pattern = `^[[:space:]]*// (${RULES.map(([rule]) => rule).join('|')}):`;
  const search = Bun.spawnSync(
    [
      'git',
      'grep',
      '--untracked',
      '-nE',
      pattern,
      '--',
      '*.ts',
      '*.tsx',
      '*.mts',
      '*.cts',
      '*.js',
      '*.jsx',
      '*.mjs',
      '*.cjs',
    ],
    {
      cwd: repositoryRoot,
    },
  );
  const matches = search.stdout.toString().split('\n').filter(Boolean);
  // An empty answer is a broken search, not a clean repository.
  expect(matches.length, search.stderr.toString()).toBeGreaterThan(0);
  expect(outsideTheirScan(matches), 'The rule never reads this file; remove the comment.').toEqual([]);
});

test('a reason in a component, a test helper or a script is refused by its rule', () => {
  const write = '// separate-writes: independent — each write is complete without the other';
  const read = '  // unpaged-read: one-record — the history of one project, changed by hand';
  expect(
    outsideTheirScan([
      `lib/jobs/actions.ts:4:${write}`,
      `components/jobs/list.tsx:4:${read}`,
      `components/jobs/list.tsx:9:${write}`,
      `tests/audit/support/steps.ts:4:${read}`,
      `lib/testing/fixtures/world.ts:4:${write}`,
      `scripts/report.ts:4:${read}`,
    ]),
  ).toEqual([
    `components/jobs/list.tsx:9:${write}`,
    `tests/audit/support/steps.ts:4:${read}`,
    `lib/testing/fixtures/world.ts:4:${write}`,
    `scripts/report.ts:4:${read}`,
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
