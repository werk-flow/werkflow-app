// A pull request converts a screen only with a current comparison with the design in its body
// (docs/technical/drift-guard.md, "Compared before converted"). Each case plants one fault in a real history.
import { expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { git } from '../fixtures/ci-job-repository';
import { committedFileText } from '../publication/shrink-only-lists';
import { temporaryDirectory } from '../temporary-directory';
import { verifyDesignComparison } from './design-comparison';

const LIST = 'lib/testing/drift/unconverted-screens.json';
const PAGE = 'app/kunden/page.tsx';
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
