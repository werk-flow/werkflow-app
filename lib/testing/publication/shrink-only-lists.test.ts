// check:changed scans lib/testing/{interaction-audit/baseline,journey-clicks,lab-shift-baseline}.json
// check:changed scans lib/testing/skeleton-geometry/*.json
// check:changed scans lib/testing/drift/{converted-files,unconverted-screens}.json
// Rule test: a shrink-only list never gains an entry or raises a ceiling against the publication base.
// check:changed scans lib/ui/{forbidden-action,primary-actions,status-map}-baseline.json
// check:changed scans eslint-rules/*-ratchet.json lib/{ai,conventions,security}/*.json lib/testing/selection/change-triggers.ts
// check:changed scans supabase/tests/{hot_read_volume,security_boundaries}.sql tests/golden/support/timeouts.ts
// check:changed scans lib/conventions/{action-failure-shape,database-business-dates,database-function-races,duplicate-helpers,effective-member-checks}.test.ts
// check:changed scans lib/conventions/{form-validation-focus,live-view-reads,live-view-stale,navigation-refresh}.test.ts
// check:changed scans lib/conventions/{portable-script-dates,read-error-visibility,related-writes,reviewed-set-actions}.test.ts
// check:changed scans lib/conventions/{route-loading,route-render-owner,server-action-feedback,tenant-scope,unpaged-reads}.test.ts
// check:changed scans lib/{ai/live/transfer-budget,attention/count-volume,realtime/debounce-ownership,ui/empty-state-copy}.test.ts
// check:changed scans lib/{security/rate-limit-inventory,testing/spec-support/{confirmed-locators,persisted-returns}}.test.ts
import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  committedFileText,
  growthProblems,
  listEntries,
  ratchetBase,
  SHRINK_ONLY_LISTS,
  shrinkOnlyProblems,
  type ShrinkOnlyList,
} from './shrink-only-lists';

const repositoryRoot = resolve(import.meta.dir, '../../..');
/** CI sets it from the owner's `approved: list growth` label on the pull request; nobody else sets it. */
const GROWTH_APPROVED = process.env.SHRINK_ONLY_GROWTH_APPROVED === 'true';

function workingTreeText(file: string): string | null {
  const path = resolve(repositoryRoot, file);
  return existsSync(path) ? readFileSync(path, 'utf8') : null;
}

test('every registered shrink-only list is found in the working tree', () => {
  const missing = SHRINK_ONLY_LISTS.filter((list) => listEntries(list, workingTreeText(list.file)) === null);
  expect(missing.map((list) => `${list.id}: ${list.file}`)).toEqual([]);
});

test("no shrink-only list grew since the merge base with the PR's base branch", () => {
  const base = ratchetBase(repositoryRoot, process.env);
  expect(
    shrinkOnlyProblems(
      (file) => committedFileText(repositoryRoot, base, file),
      workingTreeText,
      SHRINK_ONLY_LISTS,
      { growthApproved: GROWTH_APPROVED },
    ),
    `A shrink-only list may lose entries and lower ceilings, never gain or raise them (base ${base}). Fix the code instead of widening its exception, or ask the owner (docs/technical/testing.md, "Grow a shrink-only list").`,
  ).toEqual([]);
});

test("a PR into e17/new-design that grows a list only that branch holds fails; the owner's approval lets it pass", () => {
  const directory = mkdtempSync(join(tmpdir(), 'ratchet-base-'));
  const git = (...args: string[]): string =>
    execFileSync(
      'git',
      ['-c', 'user.name=CI', '-c', 'user.email=ci@example.invalid', '-c', 'commit.gpgsign=false', ...args],
      { cwd: directory, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    ).trim();
  const list = SHRINK_ONLY_LISTS.find(
    (candidate) => candidate.file === 'lib/testing/drift/unconverted-screens.json',
  );
  if (!list) throw new Error('The unconverted screens are no shrink-only list.');
  const save = (screens: string[]): string => {
    mkdirSync(join(directory, 'lib/testing/drift'), { recursive: true });
    writeFileSync(join(directory, list.file), JSON.stringify(screens));
    git('add', '--all');
    git('commit', '--quiet', '--no-verify', '--message', screens.join(' ') || 'empty');
    return git('rev-parse', 'HEAD');
  };
  try {
    git('init', '--quiet', '--initial-branch=main');
    writeFileSync(join(directory, 'README.md'), 'main\n');
    git('add', '--all');
    git('commit', '--quiet', '--no-verify', '--message', 'Main without the list');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    // e17/new-design holds the list main lacks; the PR adds a screen to it.
    git('update-ref', 'refs/remotes/origin/e17/new-design', save(['admin-kunden']));
    save(['admin-kunden', 'admin-ki']);
    const problems = (env: Record<string, string>, growthApproved = false): string[] => {
      const base = ratchetBase(directory, env);
      return shrinkOnlyProblems(
        (file) => committedFileText(directory, base, file),
        (file) => committedFileText(directory, 'HEAD', file),
        [list],
        { growthApproved },
      );
    };
    const growth = [`unconverted screens (${list.file}) gained "admin-ki"`];
    expect(problems({ GITHUB_BASE_REF: 'e17/new-design' })).toEqual(growth);
    expect(problems({ GITHUB_BASE_REF: 'e17/new-design' }, true)).toEqual([]);
    // Measured from main, the list is new there and its growth unseen: the gap the PR's base closes.
    expect(problems({})).toEqual([]);
    expect(() => ratchetBase(directory, { GITHUB_BASE_REF: 'e18/unknown' })).toThrow(
      'The merge base with origin/e18/unknown cannot be read',
    );
    // A push run (ci.yml, an epic branch) reads no labels; it measures from its own branch, whose
    // pull request runs already judged each growth with its approval.
    git('update-ref', 'refs/remotes/origin/e17/new-design', 'HEAD');
    const push = { GITHUB_EVENT_NAME: 'push', GITHUB_REF_NAME: 'e17/new-design' };
    expect(ratchetBase(directory, push)).toBe(git('rev-parse', 'HEAD'));
    expect(problems(push)).toEqual([]);
    // A pull request's own base wins over a ref name.
    expect(problems({ ...push, GITHUB_EVENT_NAME: 'pull_request', GITHUB_BASE_REF: 'main' })).toEqual([]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

const plantedRecord: ShrinkOnlyList = {
  id: 'planted record',
  file: 'lib/planted.test.ts',
  extract: { kind: 'variable', name: 'REVIEWED' },
};
const plantedCeilings: ShrinkOnlyList = {
  id: 'planted ceilings',
  file: 'eslint-rules/planted.json',
  extract: { kind: 'json', path: ['functions'] },
};
const record = (entries: string): string =>
  `const REVIEWED: Readonly<Record<string, string>> = {\n${entries}\n};\n`;
const ceilings = (value: number, extra = ''): string =>
  JSON.stringify({ functions: { 'lib/a.ts': { 'load@1': value, ...(extra ? { [extra]: 90 } : {}) } } });
const growth = (list: ShrinkOnlyList, base: string, current: string): string[] => {
  const currentEntries = listEntries(list, current);
  if (currentEntries === null) throw new Error('the planted list is missing');
  return growthProblems(list, listEntries(list, base), currentEntries);
};

test('a raised ceiling and a new entry are refused; a lowered ceiling and a removed entry pass', () => {
  expect(growth(plantedCeilings, ceilings(120), ceilings(130))).toEqual([
    'planted ceilings (eslint-rules/planted.json) raised "lib/a.ts.load@1" from 120 to 130',
  ]);
  expect(growth(plantedCeilings, ceilings(120), ceilings(120, 'save@9'))).toEqual([
    'planted ceilings (eslint-rules/planted.json) gained "lib/a.ts.save@9"',
  ]);
  expect(growth(plantedCeilings, ceilings(120), ceilings(110))).toEqual([]);
  expect(growth(plantedCeilings, ceilings(120, 'save@9'), ceilings(120))).toEqual([]);
  expect(
    growth(
      plantedRecord,
      record(`  'a.ts::load': 'one job',`),
      record(`  'a.ts::load': 'one job',\n  'b.ts::read': 'one day',`),
    ),
  ).toEqual(['planted record (lib/planted.test.ts) gained "b.ts::read"']);
  expect(
    growth(
      plantedRecord,
      record(`  'a.ts::load': 'one job',\n  'b.ts::read': 'x',`),
      record(`  'b.ts::read': 'reworded reason',`),
    ),
  ).toEqual([]);
});

test('array lists key by their identifying strings, and a setter added to an entry is growth', () => {
  const list: ShrinkOnlyList = {
    id: 'planted array',
    file: 'eslint.config.mjs',
    extract: { kind: 'variable', name: 'exceptions' },
  };
  const array = (setters: string): string =>
    `const exceptions = [\n  { file: 'a.ts', setters: [${setters}], reason: 'why' },\n];\n`;
  expect(growth(list, array(`'setA'`), array(`'setA', 'setB'`))).toEqual([
    'planted array (eslint.config.mjs) gained "a.ts.setters#setB"',
  ]);
  expect(growth(list, array(`'setA', 'setB'`), array(`'setA'`))).toEqual([]);
  // A spread into an array value hides its entries, so the owner's approval never waives it.
  const current = listEntries(list, array(`'setA', ...MORE`));
  if (current === null) throw new Error('the planted list is missing');
  expect(growthProblems(list, listEntries(list, array(`'setA'`)), current, { growthApproved: true })).toEqual(
    ['planted array (eslint.config.mjs) gained "a.ts.setters#...MORE"'],
  );
});

test('a grow-only list refuses a lost entry and lets entries join; the owner waives a loss, never a list that is gone', () => {
  const list: ShrinkOnlyList = {
    id: 'planted grow-only',
    file: 'lib/planted-grow.json',
    extract: { kind: 'json', path: [] },
    direction: 'grow',
  };
  const screens = (files: Record<string, string[]>): string => JSON.stringify(files);
  const base = screens({ 'admin-ki': ['app/ki/page.tsx', 'components/ki/chat.tsx'] });
  const run = (current: string | null, growthApproved = false) =>
    shrinkOnlyProblems(
      () => base,
      () => current,
      [list],
      { growthApproved },
    );
  expect(
    run(screens({ 'admin-ki': ['app/ki/page.tsx', 'components/ki/chat.tsx'], 'admin-kunden': ['a.tsx'] })),
  ).toEqual([]);
  expect(run(screens({ 'admin-ki': ['app/ki/page.tsx'] }))).toEqual([
    'planted grow-only (lib/planted-grow.json) lost "admin-ki#components/ki/chat.tsx"',
  ]);
  expect(run(screens({}))).toEqual([
    'planted grow-only (lib/planted-grow.json) lost "admin-ki"',
    'planted grow-only (lib/planted-grow.json) lost "admin-ki#app/ki/page.tsx"',
    'planted grow-only (lib/planted-grow.json) lost "admin-ki#components/ki/chat.tsx"',
  ]);
  expect(run(screens({ 'admin-ki': ['app/ki/page.tsx'] }), true)).toEqual([]);
  expect(run(null, true)).toEqual([
    'planted grow-only: lib/planted-grow.json no longer holds the list; update SHRINK_ONLY_LISTS',
  ]);
});

test('a list absent at the base starts its own baseline, a list gone from the tree is a problem, and approval waives only growth', () => {
  expect(growth(plantedRecord, '', record(`  'a.ts::load': 'one job',`))).toEqual([]);
  expect(
    shrinkOnlyProblems(
      () => null,
      () => 'const OTHER = {};\n',
      [plantedRecord],
    ),
  ).toEqual(['planted record: lib/planted.test.ts no longer holds the list; update SHRINK_ONLY_LISTS']);
  expect(
    shrinkOnlyProblems(
      () => record(`  'a.ts::load': 'one job',`),
      () => null,
      [plantedRecord],
    ),
  ).toEqual(['planted record: lib/planted.test.ts no longer holds the list; update SHRINK_ONLY_LISTS']);
  expect(
    shrinkOnlyProblems(
      () => null,
      () => null,
      [plantedRecord],
    ),
  ).toEqual([]);
  // The owner's approval waives growth, never a list that is gone.
  const grown = record(`  'a.ts::load': 'one job',\n  'b.ts::read': 'one day',`);
  expect(
    shrinkOnlyProblems(
      () => record(`  'a.ts::load': 'one job',`),
      () => grown,
      [plantedRecord],
    ),
  ).toEqual(['planted record (lib/planted.test.ts) gained "b.ts::read"']);
  expect(
    shrinkOnlyProblems(
      () => record(`  'a.ts::load': 'one job',`),
      () => grown,
      [plantedRecord],
      { growthApproved: true },
    ),
  ).toEqual([]);
  expect(
    shrinkOnlyProblems(
      () => record(`  'a.ts::load': 'one job',`),
      () => null,
      [plantedRecord],
      { growthApproved: true },
    ),
  ).toEqual(['planted record: lib/planted.test.ts no longer holds the list; update SHRINK_ONLY_LISTS']);
  // A list rewritten as a computed value is no readable list, never an empty one.
  expect(
    shrinkOnlyProblems(
      () => record(`  'a.ts::load': 'one job',`),
      () => 'const REVIEWED = Object.freeze(entries);\n',
      [plantedRecord],
    ),
  ).toEqual(['planted record: lib/planted.test.ts no longer holds the list; update SHRINK_ONLY_LISTS']);
});

test('a spread into a record list and a computed or opaque ceiling are growth', () => {
  expect(
    growth(
      plantedRecord,
      record(`  'a.ts::load': 'one job',`),
      record(`  'a.ts::load': 'one job',\n  ...MORE,`),
    ),
  ).toEqual(['planted record (lib/planted.test.ts) gained "...MORE"']);
  const list: ShrinkOnlyList = {
    id: 'waits',
    file: 'tests/timeouts.ts',
    extract: { kind: 'numeric-exports' },
  };
  expect(
    growth(list, 'export const UPLOAD_MS = 60_000;\n', 'export const UPLOAD_MS = 60 * 1000 * 2;\n'),
  ).toEqual(['waits (tests/timeouts.ts) raised "UPLOAD_MS" from 60000 to 120000']);
  expect(growth(list, 'export const UPLOAD_MS = 60_000;\n', 'export const UPLOAD_MS = slowest();\n')).toEqual(
    ['waits (tests/timeouts.ts) replaced the ceiling 60000 of "UPLOAD_MS" with a value it cannot compare'],
  ); // The owner's approval waives a raised ceiling, never a spread or a ceiling it cannot compare.
  const approved = (target: ShrinkOnlyList, base: string, current: string): string[] => {
    const currentEntries = listEntries(target, current);
    if (currentEntries === null) throw new Error('the planted list is missing');
    return growthProblems(target, listEntries(target, base), currentEntries, { growthApproved: true });
  };
  expect(approved(list, 'export const UPLOAD_MS = 60_000;\n', 'export const UPLOAD_MS = 90_000;\n')).toEqual(
    [],
  );
  expect(
    approved(list, 'export const UPLOAD_MS = 60_000;\n', 'export const UPLOAD_MS = slowest();\n'),
  ).toEqual([
    'waits (tests/timeouts.ts) replaced the ceiling 60000 of "UPLOAD_MS" with a value it cannot compare',
  ]);
  expect(
    approved(
      plantedRecord,
      record(`  'a.ts::load': 'one job',`),
      record(`  'a.ts::load': 'one job',\n  ...MORE,`),
    ),
  ).toEqual(['planted record (lib/planted.test.ts) gained "...MORE"']);
});

test('a JSON array keys by its items, so replacing one is growth', () => {
  const list: ShrinkOnlyList = {
    id: 'planted array',
    file: 'planted.json',
    extract: { kind: 'json', path: ['files'] },
  };
  expect(
    growth(list, JSON.stringify({ files: ['a.ts', 'b.ts'] }), JSON.stringify({ files: ['z.ts', 'b.ts'] })),
  ).toEqual(['planted array (planted.json) gained "z.ts"']);
  expect(
    growth(list, JSON.stringify({ files: ['a.ts', 'b.ts'] }), JSON.stringify({ files: ['b.ts'] })),
  ).toEqual([]);
});

test('the reviewed separate writes refuse a new action and let a removed one pass', () => {
  const list = SHRINK_ONLY_LISTS.find((entry) => entry.id === 'reviewed separate writes');
  if (!list) throw new Error('reviewed separate writes is not registered in SHRINK_ONLY_LISTS');
  const current = workingTreeText(list.file);
  if (current === null) throw new Error(`${list.file} is missing`);
  const opening = /(const ALLOWED_SEPARATE_WRITES: [^=]+= \{\n)/;
  expect(current).toMatch(opening);
  const planted = current.replace(opening, `$1  'lib/probe/actions.ts::saveTwice': 'planted reason',\n`);
  expect(growth(list, current, planted)).toEqual([
    'reviewed separate writes (lib/conventions/related-writes.test.ts) gained "lib/probe/actions.ts::saveTwice"',
  ]);
  expect(growth(list, planted, current)).toEqual([]);
});

test('the browser wait registry ratchets each exported wait', () => {
  const list: ShrinkOnlyList = {
    id: 'waits',
    file: 'tests/timeouts.ts',
    extract: { kind: 'numeric-exports' },
  };
  expect(
    growth(
      list,
      'export const UPLOAD_MS = 60_000;\n',
      'export const UPLOAD_MS = 90_000;\nexport const NEW_MS = 20_000;\n',
    ),
  ).toEqual([
    'waits (tests/timeouts.ts) raised "UPLOAD_MS" from 60000 to 90000',
    'waits (tests/timeouts.ts) gained "NEW_MS"',
  ]);
});

test('a SQL object list keys by its literal keys, so a new or computed key is growth', () => {
  const list: ShrinkOnlyList = {
    id: 'sql reads',
    file: 'planted.sql',
    extract: { kind: 'sql-object', name: 'history_reads' },
  };
  const base =
    "  history_reads constant jsonb := jsonb_build_object(\n    'a-read', 'Every row''s history, (all) of it.',\n    'b-read', format('%s', 'x'));\n";
  const grown = base.replace("'b-read'", "'b-read', 'why', 'c-read'");
  expect(growth(list, base, grown)).toEqual(['sql reads (planted.sql) gained "c-read"']);
  expect(
    growth(list, base, base.replace("'a-read', 'Every row''s history, (all) of it.',\n    ", '')),
  ).toEqual([]);
  expect(growth(list, base, base.replace("'a-read'", "lower('A-READ')"))).toEqual([
    `sql reads (planted.sql) gained "lower('A-READ')"`,
  ]);
});
