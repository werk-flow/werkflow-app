// A pull request converts a screen only with a current comparison with the design in its body
// (docs/technical/drift-guard.md, "Compared before converted"). Each case plants one fault in a real history.
import { expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { git } from '../fixtures/ci-job-repository';
import {
  committedFileText,
  renamedFiles,
  SHRINK_ONLY_LISTS,
  shrinkOnlyProblems,
} from '../publication/shrink-only-lists';
import { temporaryDirectory } from '../temporary-directory';
import { verifyDesignComparison } from './design-comparison';

const LIST = 'lib/testing/drift/unconverted-screens.json';
const PAGE = 'app/kunden/page.tsx';
/** The page file that converts these screens (lib/testing/drift/converted.ts). */
const pageFile = (...ids: string[]): Record<string, string> => ({
  [`lib/testing/drift/converted/${ids[0]}.json`]: JSON.stringify({ screens: ids, files: [PAGE], layout: {} }),
});
const screens = (...ids: string[]): Record<string, string> => ({ [LIST]: JSON.stringify(ids, null, 2) });
const line = (sha: string, elements = 12, open = 0): string =>
  `Mockup comparison: ${elements} elements, ${open} open, at ${sha}`;

/** main with three unconverted screens, and a branch on it. */
function pullRequest() {
  const root = temporaryDirectory('design-comparison-');
  git(root, 'init', '--quiet', '--initial-branch=main');
  const commit = (files: Record<string, string>): string => {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), text);
    }
    git(root, 'add', '--all');
    git(root, 'commit', '--quiet', '--message', 'change');
    return git(root, 'rev-parse', 'HEAD');
  };
  const start = commit({
    ...screens('kunden', 'anlagen', 'heute'),
    [PAGE]: 'old\n',
    'app/other.tsx': 'old\n',
    [SHARED]: 'export const Badge = 1;',
  });
  git(root, 'checkout', '--quiet', '-b', 'branch');
  /** The verdict on GitHub's checkout: the branch merged into the newest main. */
  const verdict = (text: string | null | ((merge: string) => string), prs = [7]): string => {
    git(root, 'checkout', '--quiet', '--detach', 'main');
    git(root, 'merge', '--quiet', '--no-ff', '--message', 'merge', 'branch');
    const body = typeof text === 'function' ? text(git(root, 'rev-parse', 'HEAD')) : text;
    try {
      verifyDesignComparison({
        base: git(root, 'rev-parse', 'HEAD^1'),
        head: git(root, 'rev-parse', 'branch'),
        prs,
        repository: 'werk-flow/werkflow-app',
        git: (...args) => {
          // Another commit of the checkout can start with the same short id, which git then refuses.
          if (args.some((arg) => /^[0-9a-f]{7,39}\.\./.test(arg)))
            throw new Error('short object ID is ambiguous');
          return git(root, ...args);
        },
        fileAt: (at, file) => committedFileText(root, at, file),
        read: (path) =>
          path === 'repos/werk-flow/werkflow-app/pulls/7' ? JSON.stringify({ body }) : undefined,
      });
      return 'passed';
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    } finally {
      git(root, 'checkout', '--quiet', 'branch');
    }
  };
  const onMain = (files: Record<string, string>): void => {
    git(root, 'checkout', '--quiet', 'main');
    commit(files);
    git(root, 'checkout', '--quiet', 'branch');
  };
  return { root, commit, start, verdict, onMain };
}

/** A pull request that converts `kunden` in one commit. */
function converted() {
  const pr = pullRequest();
  return { ...pr, head: pr.commit({ ...screens('anlagen', 'heute'), [PAGE]: 'new\n' }) };
}

test('a pull request that takes no screen off the list needs no body, a reordered list included', () => {
  const pr = pullRequest();
  pr.commit({ [PAGE]: 'new\n' });
  expect(pr.verdict(null, [])).toBe('passed');
  pr.commit(screens('heute', 'kunden', 'anlagen'));
  expect(pr.verdict(null, [])).toBe('passed');
});

test('a screen another pull request converted on main is not this one’s', () => {
  const pr = pullRequest();
  pr.commit({ [PAGE]: 'new\n' });
  pr.onMain(screens('anlagen', 'heute'));
  expect(pr.verdict(null, [])).toBe('passed');
});

test('a converted screen passes with a current comparison, its sha short or whole, in a CRLF body', () => {
  const { head, verdict } = converted();
  expect(verdict(`What changed.\r\n\r\n${line(head)}\r\n\r\nReview level: 1`)).toBe('passed');
  expect(verdict(line(head.slice(0, 9)))).toBe('passed');
});

test('a converted screen without a visible line fails and names the screen, the line and the next step', () => {
  const { head, verdict } = converted();
  for (const body of [null, '', `<!-- ${line(head)} -->`, `See ${line(head)}`]) {
    const problem = verdict(body);
    expect(problem).toContain('"kunden" left');
    expect(problem).toContain('add the line `Mockup comparison: <n> elements, 0 open, at <sha>`');
    expect(problem).toContain('rerun the failed Check job');
  }
});

test('zero elements, open elements and another form fail, and no message repeats the body', () => {
  const { head, verdict } = converted();
  expect(verdict(line(head, 0))).toContain('names 0 elements');
  expect(verdict(line(head, 12, 3))).toContain('has 3 open elements');
  const forged = verdict(`Mockup comparison: done ::error::forged`);
  expect(forged).toContain('does not read');
  expect(forged).not.toContain('forged');
  // A good line hides no bad one.
  expect(verdict(`${line(head)}\n${line(head, 4, 1)}`)).toContain('has 1 open elements');
});

test("main's commit, an unknown one and GitHub's own merge are no commits of the pull request", () => {
  const { start, verdict } = converted();
  for (const sha of [start, 'a'.repeat(40)])
    expect(verdict(line(sha))).toContain(`names ${sha}, which is no commit of this pull request`);
  expect(verdict((merge) => line(merge))).toContain('which is no commit of this pull request');
});

test('app code changed after the comparison makes it old; tests, docs, lint records and drift records do not', () => {
  const { head, commit, verdict } = converted();
  commit({
    'tests/audit/visual/references.spec.ts': 'x',
    'lib/kunden/read.test.ts': 'x',
    'docs/README.md': 'x',
    'eslint-rules/pattern-parts-ratchet.json': '{}',
    'lib/testing/drift/layouts.ts': 'x',
    'apps/mobile/e2e/flows/shell.yaml': 'x',
  });
  expect(verdict(line(head))).toBe('passed');
  const newest = commit({ [PAGE]: 'newer\n' });
  const problem = verdict(line(head));
  expect(problem).toContain(`The comparison at ${head} is older than the code: 1 app files changed after it`);
  expect(problem).toContain(JSON.stringify(PAGE));
  expect(verdict(line(newest))).toBe('passed');
});

test('a merge of main keeps the comparison; a conflict the pull request resolved in app code does not', () => {
  const { root, head, onMain, verdict } = converted();
  onMain({ 'app/other.tsx': 'theirs\n' });
  git(root, 'merge', '--quiet', '--message', 'merge main', 'main');
  expect(verdict(line(head))).toBe('passed');
  onMain({ [PAGE]: 'theirs\n' });
  expect(() => git(root, 'merge', '--quiet', 'main')).toThrow();
  writeFileSync(join(root, PAGE), 'resolved\n');
  git(root, 'commit', '--quiet', '--all', '--message', 'resolve');
  expect(verdict(line(head))).toContain(JSON.stringify(PAGE));
});

test('two screens in one pull request are both named, and one current line covers them', () => {
  const pr = pullRequest();
  const head = pr.commit({ ...screens('heute'), [PAGE]: 'new\n' });
  expect(pr.verdict('')).toContain('"kunden", "anlagen" left');
  expect(pr.verdict(line(head))).toBe('passed');
});

test('two pull requests that convert neighbouring screens merge without a conflict, each with its own comparison', () => {
  const pr = pullRequest();
  git(pr.root, 'branch', 'other');
  const head = pr.commit({ ...pageFile('kunden'), [PAGE]: 'new\n' });
  expect(pr.verdict('')).toContain('"kunden" left');
  expect(pr.verdict(line(head))).toBe('passed');
  git(pr.root, 'checkout', '--quiet', 'other');
  const other = pr.commit({ ...pageFile('anlagen', 'anlagen-buero'), 'app/other.tsx': 'new\n' });
  // The first one is on main now, and the second one merges with it, as GitHub's checkout does.
  git(pr.root, 'checkout', '--quiet', 'main');
  git(pr.root, 'merge', '--quiet', '--no-ff', '--message', 'first', 'branch');
  git(pr.root, 'branch', '--quiet', '--force', 'branch', 'other');
  expect(pr.verdict('')).toMatch(/^"anlagen" left/);
  expect(pr.verdict(line(other))).toBe('passed');
  git(pr.root, 'checkout', '--quiet', 'main');
  git(pr.root, 'merge', '--quiet', '--no-ff', '--message', 'second', 'branch');
  // The same two conversions as edits of the shared list conflict, because their lines are neighbours.
  git(pr.root, 'checkout', '--quiet', '-B', 'left', pr.start);
  pr.commit(screens('anlagen', 'heute'));
  git(pr.root, 'checkout', '--quiet', '-B', 'right', pr.start);
  pr.commit(screens('kunden', 'heute'));
  expect(() => git(pr.root, 'merge', '--quiet', 'left')).toThrow();
});

test('a page file that leaves takes its screens back to the unconverted ones, which the ratchet refuses', () => {
  const pr = pullRequest();
  const files = { 'lib/testing/drift/converted-files.json': '{}', ...pageFile('kunden', 'kunden-buero') };
  const base = pr.commit(files);
  const lists = SHRINK_ONLY_LISTS.filter(({ id }) => id === 'converted screen files');
  const problems = (head: string, growthApproved = false): string[] =>
    shrinkOnlyProblems(
      (file) => committedFileText(pr.root, base, file),
      (file) => committedFileText(pr.root, head, file),
      { growthApproved, renamed: renamedFiles(pr.root, base, head) },
      lists,
    );
  expect(problems(pr.commit(pageFile('anlagen')))).toEqual([]);
  git(pr.root, 'rm', '--quiet', 'lib/testing/drift/converted/kunden.json');
  const without = pr.commit(pageFile('kunden-buero'));
  expect(problems(without)).toEqual([
    'converted screen files (lib/testing/drift/converted-files.json) lost "kunden", which lib/testing/drift/unconverted-screens.json still names: a screen leaves both when it is gone',
  ]);
  expect(problems(without, true)).toEqual([]);
  // An entry that moves between the file and the folder is no loss.
  const moved = pr.commit({
    'lib/testing/drift/converted-files.json': JSON.stringify({ kunden: [PAGE] }),
  });
  expect(problems(moved)).toEqual([]);
});

test('a renamed entry and a deleted list count as screens that left', () => {
  const pr = pullRequest();
  pr.commit(screens('kunden-liste', 'anlagen', 'heute'));
  expect(pr.verdict('')).toContain('"kunden" left');
  git(pr.root, 'rm', '--quiet', LIST);
  git(pr.root, 'commit', '--quiet', '--message', 'delete');
  expect(pr.verdict('')).toContain('"kunden", "anlagen", "heute" left');
});

test('a body that cannot be read, or a run that names no single pull request, fails', () => {
  const { verdict } = converted();
  expect(verdict('', [8])).toContain('The body of #8 cannot be read');
  for (const prs of [[], [7, 8]]) expect(verdict('', prs)).toContain('names no single pull request');
});

const PREVIEW = 'components/preview.tsx';
const SHARED = 'components/badge.tsx';
const OTHER = 'app/other/page.tsx';
const KUNDEN = 'lib/testing/drift/converted/kunden.json';

function twoPages(extra: Record<string, string> = {}) {
  const pr = pullRequest();
  const head = pr.commit({
    [KUNDEN]: JSON.stringify({ screens: ['kunden'], files: [PAGE, PREVIEW], layout: {} }),
    'lib/testing/drift/converted/anlagen.json': JSON.stringify({
      screens: ['anlagen'],
      files: [OTHER],
      layout: {},
    }),
    [PAGE]: "import '@/components/preview';",
    [PREVIEW]: "import { Badge } from './parts';",
    'components/parts.ts': "export { Badge } from './badge';",
    [OTHER]: "import('@/components/badge');",
    'app/layout.tsx': "import '@/components/frame';",
    'components/frame.tsx': 'export const Frame = 1;',
    ...extra,
  });
  const rows = (customer = head, preview = head, other = head) =>
    [
      line(head, 4),
      `Mockup rows: kunden 1 from ${PAGE} at ${customer}`,
      `Mockup rows: kunden 2-3 from ${PREVIEW} at ${preview}`,
      `Mockup rows: anlagen 4 from ${OTHER} at ${other}`,
    ].join('\n');
  return { ...pr, head, rows };
}

test('only counted, distinct polish references can accompany zero open elements', () => {
  const { head, verdict } = converted();
  const polish = (value: string, open = 0) => line(head, 3, open).replace(', at', `, ${value}, at`);
  expect(verdict(polish('2 polish (V7, V19)'))).toBe('passed');
  expect(verdict(polish('2 polish (V7, V19)', 1))).toContain('has 1 open');
  for (const value of [
    '2 polish',
    '1 polish (V7, V19)',
    '2 polish (V7, V7)',
    '0 polish ()',
    '1 polish (bad)',
    '1 polish (V0)',
    '4 polish (V1, V2, V3, V4)',
  ])
    expect(verdict(polish(value))).toContain('polish');
});

test('each converted screen needs an initial comparison and every numbered element and page file needs coverage', () => {
  const { verdict, rows, head, start } = twoPages();
  const body = rows();
  expect(verdict(body)).toBe('passed');
  expect(verdict(line(head, 1))).toContain('each screen');
  expect(verdict(body.slice(body.indexOf('\n')))).toContain('Compare every element');
  for (const invalid of [
    body.replace('2-3', '3'),
    body.replace('2-3', '1-3'),
    body.replace('2-3', '3-2'),
    body.replace('4 elements', '3 elements'),
    body.replace('anlagen 4', 'kunden 4'),
    body.replace(PREVIEW, PAGE),
    body.replace(PAGE, 'components/parts.ts'),
    body.replace('kunden 1', 'kunden 0'),
    body.replace('kunden 1', 'kunden 1, 1 open'),
    body + '\nMockup rows: ::error::forged',
    rows(head, start),
  ]) {
    const problem = verdict(invalid);
    expect(problem).not.toBe('passed');
    expect(problem).not.toContain('forged');
  }
});

test('an unrelated page edit costs no comparisons, and a direct edit needs only its own rows', () => {
  const { verdict, rows, commit, head } = twoPages();
  commit({ 'app/elsewhere/page.tsx': 'export default 0;' });
  expect(verdict(line(head))).toBe('passed');
  expect(verdict(rows())).toBe('passed');
  const fixed = commit({ [PAGE]: "import '@/components/preview'; export default 1;" });
  const stale = verdict(rows(head, fixed, fixed));
  expect(stale).toContain('kunden 1');
  expect(stale).not.toContain('kunden 2-3');
  expect(stale).not.toContain('anlagen 4');
  expect(verdict(rows(fixed))).toBe('passed');
  expect(verdict(line(head))).toContain(PAGE);
});

test('every consumer of an unlisted shared input needs a fresh comparison, including through a re-export', () => {
  const { verdict, rows, commit, head } = twoPages();
  const fixed = commit({ [SHARED]: 'export const Badge = 2;' });
  const stale = verdict(rows(fixed, head, fixed));
  expect(stale).toContain('kunden 2-3');
  expect(stale).toContain(SHARED);
  expect(verdict(rows(fixed, fixed))).toContain('anlagen 4');
  expect(verdict(rows(head, fixed, fixed))).toContain('kunden 1');
  expect(verdict(rows(fixed, fixed, fixed))).toBe('passed');
  const later = commit({ [OTHER]: "import('@/components/badge'); export default 2;" });
  expect(verdict(rows(fixed, fixed, fixed))).toContain('anlagen 4');
  expect(verdict(rows(fixed, fixed, later))).toBe('passed');
});

test('an action behind a shared navigation fetch stays a screen input even when another page imports it', () => {
  const action = 'lib/attention/actions.ts';
  const elsewhere = 'app/elsewhere/page.tsx';
  const { verdict, rows, commit, head } = twoPages({
    'components/frame.tsx': "export const counts = () => fetch('/api/attention-counts');",
    'app/api/attention-counts/route.ts':
      "export { getAttentionCounts as GET } from '@/lib/attention/actions';",
    [action]: "export { read as getAttentionCounts } from './read';",
    'lib/attention/read.ts': 'export const read = () => 1;',
    [elsewhere]: "import '@/lib/attention/actions';",
  });
  commit({ [elsewhere]: "import '@/lib/attention/actions'; export default 1;" });
  expect(verdict(rows())).toBe('passed');
  const fixed = commit({
    [action]: "import { read } from './read'; export const getAttentionCounts = () => read() + 1;",
  });
  expect(verdict(line(head))).toContain(action);
  expect(verdict(rows(fixed, head, fixed))).toContain('kunden 2-3');
  const later = commit({ 'lib/attention/read.ts': 'export const read = () => 2;' });
  expect(verdict(rows(fixed, fixed, fixed))).toContain('lib/attention/read.ts');
  expect(verdict(rows(later, later, later))).toBe('passed');
});

test('an unresolved handler import prevents reuse even for a file another page imports', () => {
  const { commit, verdict, head } = twoPages({
    'app/api/[id]/route.ts': 'export const GET = () => import(name);',
    'app/elsewhere/page.tsx': "import '@/lib/data';",
    'lib/data.ts': 'export default 1;',
  });
  commit({ 'lib/data.ts': 'export default 2;' });
  expect(verdict(line(head))).toContain('lib/data.ts');
});

test('implicit layout dependencies and unknown files invalidate even the rows with no direct import', () => {
  const { verdict, rows, commit } = twoPages();
  let previous: string | undefined;
  for (const path of [
    'components/frame.tsx',
    'app/globals.css',
    'new-folder/theme.ts',
    'components/unclaimed.tsx',
  ]) {
    const changed = commit({ [path]: 'changed' });
    const stale = verdict(rows(changed, changed, previous));
    expect(stale).toContain('anlagen 4');
    expect(stale).toContain(path);
    expect(verdict(line(changed))).toBe('passed');
    previous = changed;
  }
});

test('unresolved imports and missing records never prove an unrelated edit safe', () => {
  const pr = twoPages();
  const dynamic = pr.commit({ [PAGE]: 'import(name);' });
  pr.commit({ 'app/elsewhere/page.tsx': 'changed' });
  expect(pr.verdict(line(dynamic))).toContain('app/elsewhere/page.tsx');
  const legacy = converted();
  legacy.commit({ 'app/other.tsx': 'new' });
  expect(legacy.verdict(line(legacy.head))).toContain('app/other.tsx');
});

test('a later conversion or a narrowed page record cannot inherit the earlier comparison', () => {
  const pr = pullRequest();
  const first = pr.commit(pageFile('kunden'));
  pr.commit(pageFile('anlagen'));
  expect(pr.verdict(line(first))).toContain('anlagen.json');
  const { verdict, head, commit } = twoPages();
  const changed = commit({ ...pageFile('kunden'), [PREVIEW]: 'changed' });
  expect(verdict(line(head))).toContain('kunden.json');
  expect(verdict(line(changed))).toBe('passed');
});

test('a clean merge keeps row evidence, a shared conflict resolution needs another comparison', () => {
  const { root, rows, verdict, onMain, commit } = twoPages();
  onMain({ [SHARED]: 'export const Badge = 2;' });
  git(root, 'merge', '--quiet', '--message', 'merge main', 'main');
  expect(verdict(rows())).toBe('passed');
  commit({ [SHARED]: 'export const Badge = 3;' });
  onMain({ [SHARED]: 'export const Badge = 4;' });
  const before = git(root, 'rev-parse', 'HEAD');
  expect(() => git(root, 'merge', '--quiet', 'main')).toThrow();
  const after = commit({ [SHARED]: 'export const Badge = 5;' });
  expect(verdict(rows(after, before, after))).toContain('kunden 2-3');
  expect(verdict(rows(after, after, after))).toBe('passed');
});

test('adding a role to the same page still needs a full comparison with both screens', () => {
  const { commit, verdict } = pullRequest();
  const first = commit(pageFile('kunden'));
  const second = commit(pageFile('kunden', 'anlagen'));
  expect(
    verdict(
      [
        line(first, 2),
        `Mockup rows: kunden 1 from ${PAGE} at ${second}`,
        `Mockup rows: anlagen 2 from ${PAGE} at ${second}`,
      ].join('\n'),
    ),
  ).toContain('"anlagen" joined');
  expect(verdict(line(second, 2))).toBe('passed');
});

test('rows cannot predate the full comparison even when no app file changed', () => {
  const { commit, verdict, head, rows } = twoPages();
  const later = commit({ 'docs/README.md': 'changed' });
  expect(verdict(rows().replace(line(head, 4), line(later, 4)))).toContain('after the full comparison');
});

test('a stale full line still fails among unrelated files after a merge, as in #1917', () => {
  const { root, onMain, commit, head, verdict } = twoPages();
  onMain({ 'docs/README.md': 'new on main' });
  git(root, 'merge', '--quiet', '--message', 'merge main', 'main');
  const fixed = commit({
    ...Object.fromEntries(
      Array.from({ length: 26 }, (_, index) => [`app/other-${index}/page.tsx`, 'export default 0;']),
    ),
    [PREVIEW]: "import { Badge } from './parts'; export default Badge;",
  });
  const stale = verdict(line(head, 79));
  expect(stale).toContain(PREVIEW);
  expect(stale).toContain('1 app files changed');
  expect(verdict(line(fixed, 79))).toBe('passed');
});
