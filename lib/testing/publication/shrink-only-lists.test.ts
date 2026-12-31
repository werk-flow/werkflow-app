// check:changed scans lib/testing/{interaction-audit/baseline,journey-clicks,lab-shift-baseline}.json
// check:changed scans lib/testing/skeleton-geometry/*.json
// check:changed scans lib/testing/drift/{converted-files,removed-views,unconverted-screens}.json lib/testing/drift/converted/*.json
// Rule test: a shrink-only list never gains an entry or raises a ceiling against the publication base.
// check:changed scans lib/ui/{forbidden-action,primary-actions,status-map}-baseline.json
// check:changed scans eslint-rules/*-ratchet.json lib/{conventions,security}/*.json lib/testing/selection/change-triggers.ts
// check:changed scans supabase/tests/security_boundaries.sql tests/golden/support/timeouts.ts
// check:changed scans lib/conventions/{action-failure-shape,database-business-dates,database-function-races,duplicate-helpers,effective-member-checks}.test.ts
// check:changed scans lib/conventions/{read-error-visibility,reviewed-set-actions}.test.ts
// check:changed scans lib/{ai/live/transfer-budget,attention/count-volume,realtime/debounce-ownership}.test.ts
// check:changed scans lib/security/rate-limit-inventory.test.ts
import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { CRITICAL_JOURNEYS } from '../selection/change-triggers';
import { temporaryDirectory } from '../temporary-directory';
import {
  committedFileText,
  folderText,
  growthProblems,
  listEntries,
  publicationBase,
  renamedFiles,
  SHRINK_ONLY_LISTS,
  shrinkOnlyProblems,
  type ShrinkOnlyList,
} from './shrink-only-lists';

const repositoryRoot = resolve(import.meta.dir, '../../..');

function workingTreeText(file: string): string | null {
  const path = resolve(repositoryRoot, file);
  if (file.endsWith('/'))
    return folderText(
      readdirSync(path).map((name) => `${file}${name}`),
      workingTreeText,
    );
  return existsSync(path) ? readFileSync(path, 'utf8') : null;
}

test('every registered shrink-only list is found in the working tree', () => {
  const missing = SHRINK_ONLY_LISTS.filter((list) => listEntries(list, workingTreeText(list.file)) === null);
  expect(missing.map((list) => `${list.id}: ${list.file}`)).toEqual([]);
});

test('the files that say which screens may leave are where the registry looks for them', () => {
  const { startedOn, removedViews, routes } = registered('converted screen files');
  // A missing file would read as no reason, no route and no screen still to convert.
  expect(removedViews).toBe('lib/testing/drift/removed-views.json');
  expect(workingTreeText('lib/testing/drift/removed-views.json')).not.toBeNull();
  for (const file of [startedOn, routes]) {
    expect(file).toBeDefined();
    expect(existsSync(resolve(repositoryRoot, file ?? ''))).toBe(true);
  }
});

test('each critical journey is read, and its spec is the file that it may leave with', () => {
  const list = registered('critical journeys');
  const keys = [...(listEntries(list, workingTreeText(list.file))?.keys() ?? [])];
  // A key written as a getter or a method would not be read, and could leave unseen.
  expect(keys).toEqual(Object.keys(CRITICAL_JOURNEYS));
  // A spec in a folder below tests/golden would hold its journey for ever.
  const absent = keys.filter((key) => !existsSync(resolve(repositoryRoot, list.heldBy?.(key) ?? '')));
  expect(absent, 'Put the spec of a critical journey directly in tests/golden').toEqual([]);
});

test('no shrink-only list grew since the merge base with main', () => {
  const base = publicationBase(repositoryRoot);
  expect(
    shrinkOnlyProblems((file) => committedFileText(repositoryRoot, base, file), workingTreeText, {
      renamed: renamedFiles(repositoryRoot, base),
      exists: (file) => existsSync(resolve(repositoryRoot, file)),
    }),
    `A shrink-only list may lose entries and lower ceilings, never gain or raise them (base ${base}). Fix the code instead of widening its exception (docs/technical/testing.md, "Grow a shrink-only list").`,
  ).toEqual([]);
});

const NO_RENAMES = { renamed: new Map<string, string>() };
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
  // A spread into an array value hides its entries.
  expect(growth(list, array(`'setA'`), array(`'setA', ...MORE`))).toEqual([
    'planted array (eslint.config.mjs) gained "a.ts.setters#...MORE"',
  ]);
});

test('a grow-only list refuses a lost entry and a list that is gone, and lets entries join', () => {
  const list: ShrinkOnlyList = {
    id: 'planted grow-only',
    file: 'lib/planted-grow.json',
    extract: { kind: 'json', path: [] },
    direction: 'grow',
  };
  const screens = (files: Record<string, string[]>): string => JSON.stringify(files);
  const base = screens({ 'admin-ki': ['app/ki/page.tsx', 'components/ki/chat.tsx'] });
  const run = (current: string | null) =>
    shrinkOnlyProblems(
      () => base,
      () => current,
      NO_RENAMES,
      [list],
    );
  expect(
    run(screens({ 'admin-ki': ['app/ki/page.tsx', 'components/ki/chat.tsx'], 'admin-kunden': ['a.tsx'] })),
  ).toEqual([]);
  expect(run(screens({ 'admin-ki': ['app/ki/page.tsx'] }))).toEqual([
    'planted grow-only (lib/planted-grow.json) lost "admin-ki#components/ki/chat.tsx": restore it',
  ]);
  expect(run(screens({}))).toEqual([
    'planted grow-only (lib/planted-grow.json) lost "admin-ki": restore it',
    'planted grow-only (lib/planted-grow.json) lost "admin-ki#app/ki/page.tsx": restore it',
    'planted grow-only (lib/planted-grow.json) lost "admin-ki#components/ki/chat.tsx": restore it',
  ]);
  expect(run(null)).toEqual([
    'planted grow-only: lib/planted-grow.json no longer holds the list; update SHRINK_ONLY_LISTS',
  ]);
});

test('a list absent at the base starts its own baseline, and a list gone from the tree is a problem', () => {
  expect(growth(plantedRecord, '', record(`  'a.ts::load': 'one job',`))).toEqual([]);
  expect(
    shrinkOnlyProblems(
      () => null,
      () => 'const OTHER = {};\n',
      NO_RENAMES,
      [plantedRecord],
    ),
  ).toEqual(['planted record: lib/planted.test.ts no longer holds the list; update SHRINK_ONLY_LISTS']);
  expect(
    shrinkOnlyProblems(
      () => record(`  'a.ts::load': 'one job',`),
      () => null,
      NO_RENAMES,
      [plantedRecord],
    ),
  ).toEqual(['planted record: lib/planted.test.ts no longer holds the list; update SHRINK_ONLY_LISTS']);
  expect(
    shrinkOnlyProblems(
      () => null,
      () => null,
      NO_RENAMES,
      [plantedRecord],
    ),
  ).toEqual([]);
  // A list rewritten as a computed value is no readable list, never an empty one.
  expect(
    shrinkOnlyProblems(
      () => record(`  'a.ts::load': 'one job',`),
      () => 'const REVIEWED = Object.freeze(entries);\n',
      NO_RENAMES,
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
  const wait = (value: string): string => `const REVIEWED = { UPLOAD_MS: ${value} };\n`;
  expect(growth(plantedRecord, wait('60_000'), wait('60 * 1000 * 2'))).toEqual([
    'planted record (lib/planted.test.ts) raised "UPLOAD_MS" from 60000 to 120000',
  ]);
  expect(growth(plantedRecord, wait('60_000'), wait('slowest()'))).toEqual([
    'planted record (lib/planted.test.ts) replaced the ceiling 60000 of "UPLOAD_MS" with a value it cannot compare',
  ]);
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

test('a pending write that should be optimistic is growth, new or relabelled; one that waits for another reason joins', () => {
  const list = SHRINK_ONLY_LISTS.find((entry) => entry.file === 'lib/conventions/pending-only-writes.json');
  if (!list) throw new Error('the pending-only writes are not registered in SHRINK_ONLY_LISTS');
  const writes = (reasons: Record<string, string>): string =>
    JSON.stringify(
      Object.fromEntries(
        Object.entries(reasons).map(([write, reason]) => [write, { pending: 'inline', reason }]),
      ),
    );
  const base = writes({ 'a.tsx::rename': 'baseline', 'a.tsx::issueInvoice': 'money' });
  const gained = (current: Record<string, string>): boolean => growth(list, base, writes(current)).length > 0;
  const held = { 'a.tsx::rename': 'baseline', 'a.tsx::issueInvoice': 'money' };
  expect(gained({ ...held, 'b.tsx::payInvoice': 'money' })).toBe(false);
  expect(gained({ ...held, 'b.tsx::archive': 'baseline' })).toBe(true);
  expect(gained({ ...held, 'a.tsx::issueInvoice': 'baseline' })).toBe(true);
  expect(gained({ 'a.tsx::issueInvoice': 'money' })).toBe(false);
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

const registered = (id: string): ShrinkOnlyList => {
  const list = SHRINK_ONLY_LISTS.find((entry) => entry.id === id);
  if (!list) throw new Error(`${id} is not registered in SHRINK_ONLY_LISTS`);
  return list;
};
type Tree = Readonly<Record<string, unknown>>;
/**
 * The keys a change gains or loses in a registered list; `held` and `now` are the files of each tree, and
 * `waiting` is what the list a grow-only one started on still names.
 */
function refused(
  id: string,
  [base, current]: readonly [Tree | string[], Tree | string[]],
  {
    held,
    now,
    renamed = {},
    waiting = [],
    reasons = {},
    routes = {},
  }: {
    held: string[];
    now: string[];
    renamed?: Record<string, string>;
    waiting?: string[];
    /** The reasons for removed views. */
    reasons?: Record<string, unknown>;
    /** The route of each company screen on main, or the source of the screens. */
    routes?: Record<string, string> | string;
  },
): string[] {
  const list = registered(id);
  return shrinkOnlyProblems(
    (path) => {
      if (path === list.routes && typeof routes === 'string') return routes;
      if (path === list.routes)
        return `const COMPANY_SCREENS = [${Object.entries(routes)
          .map(([id, route]) => `{ id: '${id}', route: '${route}', at: () => '/' }`)
          .join(', ')}, ...built()];`;
      return path === list.file ? JSON.stringify(base) : held.includes(path) ? '' : null;
    },
    (path) => {
      if (path === list.removedViews) return JSON.stringify(reasons);
      if (path === list.file) return JSON.stringify(current);
      if (path === list.startedOn) return JSON.stringify(waiting);
      if (path === list.folder) return null;
      // The unit run refuses a test that reads a file it does not declare.
      throw new Error(`${path} was read`);
    },
    { renamed: new Map(Object.entries(renamed)), exists: (path) => now.includes(path) },
    [list],
  ).map((problem) => problem.replace(/^.*?\) /, '').replace(/: fix it\. An entry follows .*$/, ''));
}

test('a debt follows its code into a new file, for the same thing in the same amount', () => {
  const split = { held: ['a.tsx', 'c.tsx'], now: ['a.tsx', 'b.tsx', 'c.tsx'] };
  const hash = '07fff82136845d20';
  const boxes = 'UI composition boxes';
  const planted = (keys: string[]) => ({ boxes: keys });
  // The second of two equal boxes moves and is the first in its new file.
  expect(
    refused(
      boxes,
      [planted([`a.tsx:${hash}:1`, `a.tsx:${hash}:2`]), planted([`a.tsx:${hash}:1`, `b.tsx:${hash}:1`])],
      split,
    ),
  ).toEqual([]);
  for (const [base, current] of [
    // Copied: the old entry stays.
    [[`a.tsx:${hash}:1`], [`a.tsx:${hash}:1`, `b.tsx:${hash}:1`]],
    // One leaves, two join.
    [[`a.tsx:${hash}:1`], [`b.tsx:${hash}:1`, `b.tsx:${hash}:2`]],
    // Another box.
    [[`a.tsx:${hash}:1`], ['b.tsx:6c733d370e0bdfb0:1']],
    // A file the base has: one class stands in many files.
    [[`a.tsx:${hash}:1`], [`c.tsx:${hash}:1`]],
  ] as const)
    expect(refused(boxes, [planted([...base]), planted([...current])], split)).not.toEqual([]);

  const counts = 'whole-page lookup ratchet';
  expect(refused(counts, [{ 'a.tsx': 5 }, { 'a.tsx': 2, 'b.tsx': 3 }], split)).toEqual([]);
  expect(refused(counts, [{ 'a.tsx': 5 }, { 'a.tsx': 3, 'b.tsx': 3 }], split)).toEqual(['gained "b.tsx"']);
  expect(
    refused(
      counts,
      [
        { 'a.tsx': 5, 'c.tsx': 1 },
        { 'a.tsx': 3, 'c.tsx': 3 },
      ],
      split,
    ),
  ).toEqual(['raised "c.tsx" from 1 to 3']);

  // A value that is no number hides its count, so no count pays for it.
  expect(refused(counts, [{ 'a.tsx': 5 }, { 'a.tsx': 2, 'b.tsx': '30' }], split)).toEqual(['gained "b.tsx"']);

  // A file that does not exist takes nothing, and an allowance below zero pays for nothing.
  expect(refused(counts, [{ 'a.tsx': 5 }, { 'a.tsx': 2, 'gone.tsx': 3 }], split)).toEqual([
    'gained "gone.tsx"',
  ]);
  expect(refused(counts, [{ 'a.tsx': 5 }, { 'a.tsx': -1, 'b.tsx': 6 }], split)).toEqual(['gained "b.tsx"']);
  // A count that holds no case moved nothing.
  for (const none of [0, -1, 0.5])
    expect(refused(counts, [{ 'a.tsx': 5 }, { 'a.tsx': 4, 'b.tsx': none }], split)).toEqual([
      'gained "b.tsx"',
    ]);
});

test('only an entry that counts each case moves: a name or a whole file can hold two', () => {
  const split = { held: ['a.tsx'], now: ['b.tsx'] };
  const parts = 'pattern parts exceptions';
  const hash = ':66d2a634fd6f72f8';
  expect(refused(parts, [[`a.tsx${hash}:1`], [`b.tsx${hash}:1`]], split)).toEqual([]);
  // One import, one call or one file, however often the code uses it.
  for (const entry of [' -> components/ui/card.tsx', '::updateJob', '', hash, '#jobs'])
    expect(refused(parts, [[`a.tsx${entry}`], [`b.tsx${entry}`]], split), entry).toEqual([
      `gained "b.tsx${entry}"`,
    ]);
  const write = (file: string) => ({ [`${file}::updateJob`]: { pending: 'inline', reason: 'baseline' } });
  expect(
    refused('pending-only writes that should be optimistic', [write('a.tsx'), write('b.tsx')], split),
  ).toHaveLength(2);
  expect(refused('create placement breaches', [['a.tsx::Shell'], ['b.tsx::Shell']], split)).toHaveLength(1);
  const moving = SHRINK_ONLY_LISTS.filter(({ movesWithFile }) => movesWithFile);
  const names = moving.flatMap((list) =>
    [...(listEntries(list, workingTreeText(list.file)) ?? [])]
      .filter(([key, value]) => value === null && !/:[0-9a-f]{16}:\d+$/.test(key))
      .map(([key]) => `${list.id}: ${key}`),
  );
  // A frame that a converted file reaches through its imports has no fingerprint, so it stays where it is.
  expect(names.filter((name) => !/^pattern parts exceptions: .+ -> .+$/.test(name))).toEqual([]);
});

test('a list whose keys are no real path, or hold several cases, never moves', () => {
  const split = { held: ['app/(app)/anfragen/(page)/page.tsx'], now: ['app/(app)/anfragen/page.tsx'] };
  const [table, other] = [['clients'], ['clients', 'jobs']];
  expect(
    refused(
      'live view table gaps',
      [
        { 'components/a.tsx::A::view': other, 'app/(app)/anfragen/page.tsx::A::view': table },
        { 'components/a.tsx::A::view': table, 'app/(app)/anfragen/page.tsx::A::view': other },
      ],
      split,
    ),
  ).toEqual(['gained "app/(app)/anfragen/page.tsx::A::view#jobs"']);
  const effects = registered('derived-state effects');
  const exceptions = (...entries: [string, string[]][]): string =>
    `const derivedStateEffectExceptions = ${JSON.stringify(entries.map(([file, setters]) => ({ file, setters })))};`;
  const at = (text: string, file: string) => (path: string) =>
    path === effects.file ? text : path === file ? '' : null;
  // One exception with two setters becomes two exceptions with one each.
  expect(
    shrinkOnlyProblems(
      at(exceptions(['a.ts', ['setA', 'setB']]), 'a.ts'),
      at(exceptions(['b.ts', ['setA']], ['b.ts', ['setB']]), 'b.ts'),
      NO_RENAMES,
      [effects],
    ),
  ).not.toEqual([]);
});

test('a critical journey joins freely and leaves only together with its golden group', () => {
  const list = registered('critical journeys');
  const journeys = (...ids: string[]): string =>
    `export const CRITICAL_JOURNEYS = { ${ids.map((id) => `'golden:${id}': { role: 'admin', journey: 'x' }`).join(', ')} };`;
  const spec = (id: string): string => `tests/golden/${id}.spec.ts`;
  const groups = ['p1-21', 'p1-22', 'p1-23'];
  const change = (
    critical: string[],
    specs = groups,
    renamed: [string, string][] = [],
    before = ['p1-21', 'p1-23'],
  ): string[] => {
    const at = (ids: string[], held: string[]) => (path: string) =>
      path === list.file ? journeys(...ids) : held.map(spec).includes(path) ? '' : null;
    return shrinkOnlyProblems(
      at(before, [...groups, ...before]),
      at(critical, specs),
      { renamed: new Map(renamed) },
      [list],
    );
  };
  const lost = `critical journeys (${list.file}) lost "golden:p1-23": restore it, or list it under the new name when tests/golden/p1-23.spec.ts was renamed`;
  expect(change(['p1-21', 'p1-23', 'p1-22'])).toEqual([]);
  // The swap that dropped the month's close, and a journey that leaves alone.
  expect(change(['p1-21', 'p1-22'])).toEqual([lost]);
  expect(change(['p1-21'])).toEqual([lost]);
  expect(change(['p1-21'], ['p1-21', 'p1-22'])).toEqual([]);
  // A renamed group is still there, so its journey stays under the new name.
  const rename: [string, string][] = [[spec('p1-23'), spec('p1-30')]];
  expect(change(['p1-21'], ['p1-21', 'p1-22', 'p1-30'], rename)).toEqual([lost]);
  expect(change(['p1-21', 'p1-30'], ['p1-21', 'p1-22', 'p1-30'], rename)).toEqual([]);
  // A group whose name has a dot is a group like the others.
  const dotted = (critical: string[], specs: string[], renamed: [string, string][] = []): string[] =>
    change([...critical, 'p1-21', 'p1-23'], [...specs, ...groups], renamed, [
      'p1-21',
      'p1-23',
      'p1-22.close',
    ]);
  expect(dotted([], ['p1-22.close'])).toEqual([lost.replaceAll('p1-23', 'p1-22.close')]);
  const close: [string, string][] = [[spec('p1-22.close'), spec('p1-22.end')]];
  expect(dotted([], ['p1-22.end'], close)).toEqual([lost.replaceAll('p1-23', 'p1-22.close')]);
  expect(dotted(['p1-22.end'], ['p1-22.end'], close)).toEqual([]);
  // A key that is no golden group has no spec file to live as long as.
  expect(() => list.heldBy?.('audit:wave-2:p1-23')).toThrow('"audit:wave-2:p1-23" is no golden group');
});

test('a new or longer browser wait is growth, also as the second constant of a statement', () => {
  const list = registered('browser wait registry');
  const upload = (value: string): string => `export const UPLOAD_MS = ${value};\n`;
  const change = (current: string): string[] =>
    shrinkOnlyProblems(
      () => upload('60_000'),
      () => current,
      NO_RENAMES,
      [list],
    ).map((problem) => problem.replace(/^.*?\) /, ''));
  expect(change(upload('60_000') + 'export const EXPORT_MS = 30_000;\n')).toEqual(['gained "EXPORT_MS"']);
  // A new name does not free a wait from its number.
  expect(change('export const FILE_UPLOAD_MS = 120_000;\n')).toEqual(['gained "FILE_UPLOAD_MS"']);
  expect(change(upload('30_000'))).toEqual([]);
  expect(change(upload('60 * 1000 * 2'))).toEqual(['raised "UPLOAD_MS" from 60000 to 120000']);
  expect(change(upload('slowest()'))).toEqual([
    'replaced the ceiling 60000 of "UPLOAD_MS" with a value it cannot compare',
  ]);
  expect(change('export const EXPORT_MS = 30_000,\n  UPLOAD_MS = 90_000;\n')).toEqual([
    'gained "EXPORT_MS"',
    'raised "UPLOAD_MS" from 60000 to 90000',
  ]);
  expect(change(upload('60_000') + 'export const EXPORT_MS = slowest();\n')).toEqual(['gained "EXPORT_MS"']);
});

test('a raised KI transfer ceiling and one for a new flow are growth', () => {
  const list = registered('KI transfer ceilings');
  const ceilings = (flows: string): string => `const TRANSFER_CEILINGS = { ${flows} };`;
  const held = "'live turn': { bytes: 9_600, messages: 48 }";
  const change = (flows: string): string[] =>
    shrinkOnlyProblems(
      () => ceilings(held),
      () => ceilings(flows),
      NO_RENAMES,
      [list],
    ).map((problem) => problem.replace(/^.*?\) /, ''));
  expect(change(held.replace('48', '40'))).toEqual([]);
  expect(change(held.replace('9_600', '11_170'))).toEqual(['raised "live turn.bytes" from 9600 to 11170']);
  expect(change(`${held}, 'new flow': { bytes: 1 }`)).toEqual([
    'gained "new flow"',
    'gained "new flow.bytes"',
  ]);
});

test('no list that guards the database, a permission or money lets an entry move', () => {
  const guarded = (list: ShrinkOnlyList): boolean =>
    /^(?:supabase|lib\/security|lib\/ai)\/|reviewed-set|forbidden-action|unclaimed-retry-keys|unchecked-member-reads|database-|effective-member|tenant-scope|read-error-visibility/.test(
      list.file,
    );
  expect(SHRINK_ONLY_LISTS.filter((list) => guarded(list) && list.movesWithFile).map(({ id }) => id)).toEqual(
    [],
  );
  const gaps = (file: string): string =>
    `const EXISTING_REVIEWED_SET_GAPS = { '${file}::removeMember': 'why' };`;
  const list = registered('reviewed-set action gaps');
  expect(
    shrinkOnlyProblems(
      (path) => (path === list.file ? gaps('lib/a.ts') : null),
      () => gaps('lib/b.ts'),
      NO_RENAMES,
      [list],
    ),
  ).toEqual([`${list.id} (${list.file}) gained "lib/b.ts::removeMember"`]);
});

test('a converted file leaves its screen only when it is gone, and its new name takes its place', () => {
  const page = 'app/ki/page.tsx';
  const [chat, panel] = ['components/chat.tsx', 'components/panel.tsx'];
  const base = { 'admin-ki': [page, chat], 'admin-start': ['app/start/page.tsx'] };
  const start = { 'admin-start': base['admin-start'] };
  const held = [page, chat, 'app/start/page.tsx'];
  const change = (current: Tree, now: string[], renamed: Record<string, string> = {}) =>
    refused('converted screen files', [base, current], { held, now, renamed });
  const rest = [page, 'app/start/page.tsx'];
  const seen = `lost "admin-ki#${chat}", which git sees renamed to "${panel}": list that file. If it is another one, delete and add in two pull requests`;
  // Deleted, or renamed with its entry.
  expect(change({ ...start, 'admin-ki': [page] }, rest)).toEqual([]);
  expect(change({ ...start, 'admin-ki': [page, panel] }, [...rest, panel], { [chat]: panel })).toEqual([]);
  // Still there, or renamed out of the rule. Another screen does not stand in for its own.
  expect(change({ ...start, 'admin-ki': [page] }, held)).toEqual([
    `lost "admin-ki#${chat}", which was not deleted: list it again, under another screen if this one is gone`,
  ]);
  expect(change({ ...start, 'admin-ki': [page] }, [...rest, panel], { [chat]: panel })).toEqual([seen]);
  expect(
    change({ 'admin-ki': [page], 'admin-start': [...base['admin-start'], panel] }, [...rest, panel], {
      [chat]: panel,
    }),
  ).toEqual([seen]);
  // A screen that is gone leaves behind what still exists: another screen takes it.
  expect(change({ 'admin-start': [...base['admin-start'], chat] }, ['app/start/page.tsx', chat])).toEqual([]);
  expect(change(start, ['app/start/page.tsx', chat])).toEqual([
    `lost "admin-ki#${chat}", which was not deleted: list it again, under another screen if this one is gone`,
  ]);
  expect(change(start, ['app/start/page.tsx', panel], { [chat]: panel })).toEqual([seen]);
  // A file neither tree holds was never deleted.
  expect(
    refused('converted screen files', [{ 'admin-ki': [page, chat] }, { 'admin-ki': [page] }], {
      held: [page],
      now: [page],
    }),
  ).toEqual([
    `lost "admin-ki#${chat}", which was not deleted: list it again, under another screen if this one is gone`,
  ]);
});

const STAYS =
  'whose page was not deleted: restore it, or say in lib/testing/drift/removed-views.json why this role or state is gone';

test('a page that stays keeps the screen of every role and state', () => {
  const months = ['app/buchhaltung/page.tsx', 'components/months.tsx', 'components/filter.tsx'];
  const base = { 'admin-buchhaltung': months, 'buero-buchhaltung': months };
  const lost = `lost "buero-buchhaltung", ${STAYS}`;
  const change = (now: string[], renamed: Record<string, string> = {}) =>
    refused('converted screen files', [base, { 'admin-buchhaltung': now }], { held: months, now, renamed });
  expect(change(months)).toEqual([lost]);
  // A deleted component or a renamed page is no deleted page.
  expect(change(months.slice(0, 2))).toEqual([lost]);
  const moved = 'app/monate/page.tsx';
  expect(change([moved, ...months.slice(1)], { 'app/buchhaltung/page.tsx': moved })).toEqual([lost]);
  // A screen without a page of its own leaves with a file of it.
  const dialog = { 'dialog-auftrag': ['components/dialog.tsx', 'components/fields.tsx'], 'admin-start': [] };
  const close = (now: string[]) =>
    refused('converted screen files', [dialog, { 'admin-start': ['components/fields.tsx'] }], {
      held: dialog['dialog-auftrag'],
      now,
    });
  expect(close(['components/fields.tsx'])).toEqual([]);
  expect(close(dialog['dialog-auftrag'])).toContain(`lost "dialog-auftrag", ${STAYS}`);
});

test('a view leaves a page that stays only with a reason, which holds while the view is absent', () => {
  const component = 'components/months.tsx';
  const months = ['app/buchhaltung/page.tsx', component];
  const both = { 'admin-buchhaltung': months, 'buero-buchhaltung': months };
  const admin = { 'admin-buchhaltung': months };
  const why = 'The office opens the same view as the admin since both hold the same rights.';
  const stated = { 'buero-buchhaltung': why };
  const change = (
    lists: readonly [Tree, Tree],
    reasons: Record<string, string>,
    files: { now?: string[]; waiting?: string[] } = {},
  ) => refused('converted screen files', lists, { held: months, now: months, reasons, ...files });
  const lost = `lost "buero-buchhaltung", ${STAYS}`;

  expect(change([both, admin], stated)).toEqual([]);
  expect(change([both, admin], {})).toEqual([lost]);
  expect(change([both, admin], { 'buero-buchhaltung': ' gone ' })).toEqual([
    'needs 30 or more characters that say why "buero-buchhaltung" is gone',
  ]);
  // A reason names its one view, not another one or a file of it.
  for (const other of ['buero-kunden', 'buero-buchhaltun', `buero-buchhaltung#${component}`])
    expect(change([both, admin], { [other]: why })).toEqual([lost]);
  expect(change([both, { 'admin-start': months }], stated)).toEqual([`lost "admin-buchhaltung", ${STAYS}`]);

  // The view returns, converted or not: its reason goes, so a second removal needs a new one.
  const back = 'calls "buero-buchhaltung" gone, which is still a screen: delete that reason';
  expect(change([admin, both], stated)).toEqual([back]);
  expect(change([admin, admin], stated, { waiting: ['buero-buchhaltung'] })).toEqual([back]);

  // The queue compares two changes at once: one removes the view, the next one the page. The reason may stay or go.
  const none = { 'admin-start': [component] };
  const pageGone = { now: [component] };
  for (const reasons of [stated, {}]) {
    expect(change([admin, none], reasons, pageGone)).toEqual([]);
    expect(change([both, none], reasons, pageGone)).toEqual([]);
  }
});

test('each refusal says how to repair it, and only a list whose entries move tells to move one', () => {
  const split = { held: ['a.tsx'], now: ['a.tsx', 'b.tsx'] };
  const repair = 'only into a file that is new in this pull request';
  const lists = [{ 'a.tsx': 1 }, { 'a.tsx': 1, 'b.tsx': 1 }] as const;
  const gained = (id: string): string => {
    const list = registered(id);
    return growthProblems(list, new Map(Object.entries(lists[0])), new Map(Object.entries(lists[1]))).join();
  };
  expect(gained('type assertion ratchet')).toContain(repair);
  expect(gained('interaction audit breaches')).toEndWith('gained "b.tsx"');
  expect(refused('type assertion ratchet', lists, split)).toEqual(['gained "b.tsx"']);
});

test('a converted screen leaves with its page once the unconverted list no longer names it', () => {
  const page = (list: string): string => `app/(app)/${list}/page.tsx`;
  const old = 'app/(app)/anfragen/(page)/page.tsx';
  const requests = { 'admin-anfragen': [old], 'admin-kunden': [page('kunden')] };
  const rest = { 'admin-kunden': requests['admin-kunden'] };
  // Its page moved and changed so much that git sees a deleted and a new file.
  const rewritten = { held: [old, page('kunden')], now: [page('anfragen'), page('kunden')] };
  const refusal =
    'lost "admin-anfragen", which lib/testing/drift/unconverted-screens.json still names: a screen leaves both when it is gone';
  expect(
    refused('converted screen files', [requests, rest], { ...rewritten, waiting: ['admin-anfragen'] }),
  ).toEqual([refusal]);
  expect(
    refused('converted screen files', [requests, { ...rest, 'admin-anfragen': [page('anfragen')] }], {
      ...rewritten,
      waiting: ['admin-anfragen'],
    }),
  ).toEqual([]);
  expect(refused('converted screen files', [requests, rest], rewritten)).toEqual([]);
  // One of the two screens of a page file goes with its own files; the shared ones stay with the other.
  const shared = ['app/(app)/service/(lists)/layout.tsx', 'components/service/service-navigation.tsx'];
  const [cases, equipment] = [page('service/(lists)/faelle'), page('service/(lists)/anlagen')];
  const files = [...shared, cases, equipment];
  const routes = { 'admin-servicefaelle': '/service/faelle', 'admin-anlagen': '/service/anlagen' };
  const leave = (gone: string, screen: keyof typeof routes, known: Record<string, string> = routes) => {
    const now = files.filter((file) => file !== gone);
    const stays = screen === 'admin-anlagen' ? 'admin-servicefaelle' : 'admin-anlagen';
    return refused(
      'converted screen files',
      [{ 'admin-servicefaelle': files, 'admin-anlagen': files }, { [stays]: now }],
      { held: files, now, routes: known },
    );
  };
  expect(leave(cases, 'admin-servicefaelle')).toEqual([]);
  expect(leave(equipment, 'admin-anlagen')).toEqual([]);
  // The page of the other screen does not take this one along, and a screen without a known route stays.
  expect(leave(equipment, 'admin-servicefaelle')).toEqual([`lost "admin-servicefaelle", ${STAYS}`]);
  expect(leave(cases, 'admin-servicefaelle', {})).toEqual([`lost "admin-servicefaelle", ${STAYS}`]);
});

test('a shape that a parser cannot read is refused where it joins, or its route is unknown', () => {
  const equipment = 'app/(app)/service/anlagen/page.tsx';
  const files = ['app/(app)/service/faelle/page.tsx', equipment];
  const both = { 'admin-servicefaelle': files, 'admin-anlagen': files };
  const plain = "{ id: 'admin-servicefaelle', route: '/service/faelle' }";
  const screens = (entry: string): string => `const COMPANY_SCREENS = [${entry}];`;
  const change = (routes: string, current: Tree, now: string[]) =>
    refused('converted screen files', [both, current], { held: files, now, routes });
  const unread = [
    screens("{ ...faelle, id: 'admin-servicefaelle' }"),
    screens(plain.replace(' }', ', ...anlagen }')),
    screens('...built()'),
    'const COMPANY_SCREENS = built();',
    'const SCREENS = [];',
  ];
  // Only the base is read: the plain one when a spread joins, the spread one for each later change and the revert.
  for (const routes of [screens(plain), ...unread]) expect(change(routes, both, files), routes).toEqual([]);
  const left = { 'admin-anlagen': [equipment] };
  expect(change(screens(plain), left, [equipment])).toEqual([]);
  for (const routes of unread)
    expect(change(routes, left, [equipment]), routes).toEqual([`lost "admin-servicefaelle", ${STAYS}`]);

  const list = registered('critical journeys');
  const critical = (entries: string): string => `const CRITICAL_JOURNEYS = { ${entries} };`;
  const join = (entry: string) => () =>
    shrinkOnlyProblems(
      () => critical("'golden:p1-21': {}"),
      () => critical(`'golden:p1-21': {}, ${entry}`),
      NO_RENAMES,
      [list],
    );
  for (const [entry, key] of [
    ['...MORE', '...MORE'],
    ['[CLOSE]: {}', '[CLOSE]'],
  ] as const)
    expect(join(entry), entry).toThrow(`"${key}" is no golden group`);
  const reasons = { 'buero-anlagen': ['gone'] };
  expect(() => refused('converted screen files', [both, both], { held: files, now: files, reasons })).toThrow(
    'A removed view needs its reason as text.',
  );
});

test('a renamed file is known by its old name, a new and a deleted one are not', () => {
  const root = temporaryDirectory('renamed-files-');
  const git = (...args: string[]): void => {
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], { cwd: root });
  };
  const text = (name: string): string =>
    Array.from({ length: 20 }, (_, line) => `${name} ${line}`).join('\n');
  git('init', '--quiet');
  writeFileSync(join(root, 'ä b.tsx'), text('chat'));
  writeFileSync(join(root, 'gone.tsx'), text('gone'));
  git('add', '.');
  git('commit', '--quiet', '--no-verify', '--message', 'base');
  renameSync(join(root, 'ä b.tsx'), join(root, 'panel.tsx'));
  writeFileSync(join(root, 'panel.tsx'), `${text('chat')}\nmore`);
  writeFileSync(join(root, 'new.tsx'), text('other'));
  git('rm', '--quiet', 'gone.tsx');
  git('add', '.');
  expect([...renamedFiles(root, 'HEAD')]).toEqual([['ä b.tsx', 'panel.tsx']]);
});
