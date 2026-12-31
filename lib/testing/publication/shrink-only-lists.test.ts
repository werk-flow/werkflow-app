// check:changed scans lib/testing/{interaction-audit/baseline,journey-clicks,lab-shift-baseline}.json
// check:changed scans lib/testing/skeleton-geometry/*.json
// check:changed scans lib/testing/drift/{converted-files,unconverted-screens}.json lib/testing/drift/converted/*.json
// Rule test: a shrink-only list never gains an entry or raises a ceiling against the publication base.
// check:changed scans lib/ui/{forbidden-action,primary-actions,status-map}-baseline.json
// check:changed scans eslint-rules/*-ratchet.json lib/{conventions,security}/*.json lib/testing/selection/change-triggers.ts
// check:changed scans supabase/tests/security_boundaries.sql tests/golden/support/timeouts.ts
// check:changed scans lib/conventions/{action-failure-shape,database-business-dates,database-function-races,duplicate-helpers,effective-member-checks}.test.ts
// check:changed scans lib/conventions/{read-error-visibility,reviewed-set-actions}.test.ts
// check:changed scans lib/{attention/count-volume,realtime/debounce-ownership}.test.ts
// check:changed scans lib/security/rate-limit-inventory.test.ts
import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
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

test('no shrink-only list grew since the merge base with main', () => {
  const base = publicationBase(repositoryRoot);
  expect(
    shrinkOnlyProblems((file) => committedFileText(repositoryRoot, base, file), workingTreeText, {
      renamed: renamedFiles(repositoryRoot, base),
    }),
    `A shrink-only list may lose entries and lower ceilings, never gain or raise them (base ${base}). Fix the code instead of widening its exception, or move it with its entry into a new file (docs/technical/testing.md, "Grow a shrink-only list").`,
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
    'planted grow-only (lib/planted-grow.json) lost "admin-ki#components/ki/chat.tsx"',
  ]);
  expect(run(screens({}))).toEqual([
    'planted grow-only (lib/planted-grow.json) lost "admin-ki"',
    'planted grow-only (lib/planted-grow.json) lost "admin-ki#app/ki/page.tsx"',
    'planted grow-only (lib/planted-grow.json) lost "admin-ki#components/ki/chat.tsx"',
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
/** The keys a change gains or loses in a registered list; `held` and `now` are the files of each tree. */
function refused(
  id: string,
  [base, current]: readonly [Tree | string[], Tree | string[]],
  { held, now, renamed = {} }: { held: string[]; now: string[]; renamed?: Record<string, string> },
): string[] {
  const list = registered(id);
  const tree =
    (files: string[], entries: Tree | string[]) =>
    (path: string): string | null =>
      path === list.file ? JSON.stringify(entries) : files.includes(path) ? '' : null;
  return shrinkOnlyProblems(
    tree(held, base),
    tree(now, current),
    { renamed: new Map(Object.entries(renamed)) },
    [list],
  ).map((problem) => problem.replace(/^.*?\) /, ''));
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

  const writes = 'pending-only writes that should be optimistic';
  const write = (file: string, name: string) => ({
    [`${file}::${name}`]: { pending: 'inline', reason: 'baseline' },
  });
  expect(refused(writes, [write('a.tsx', 'updateJob'), write('b.tsx', 'updateJob')], split)).toEqual([]);
  expect(refused(writes, [write('a.tsx', 'updateJob'), write('b.tsx', 'deleteJob')], split)).toEqual([
    'gained "b.tsx::deleteJob"',
    'gained "b.tsx::deleteJob.pending"',
  ]);
});

test('a key that is no real path, or that holds several cases, never moves', () => {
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
  const change = (critical: string[], specs = groups, renamed: [string, string][] = []): string[] => {
    const at = (ids: string[], held: string[]) => (path: string) =>
      path === list.file ? journeys(...ids) : held.map(spec).includes(path) ? '' : null;
    return shrinkOnlyProblems(
      at(['p1-21', 'p1-23'], groups),
      at(critical, specs),
      { renamed: new Map(renamed) },
      [list],
    ).filter((problem) => !/\.(?:role|journey)"$/.test(problem));
  };
  const lost = `critical journeys (${list.file}) lost "golden:p1-23"`;
  expect(change(['p1-21', 'p1-23', 'p1-22'])).toEqual([]);
  // The swap that dropped the month's close, and a journey that leaves alone.
  expect(change(['p1-21', 'p1-22'])).toEqual([lost]);
  expect(change(['p1-21'])).toEqual([lost]);
  expect(change(['p1-21'], ['p1-21', 'p1-22'])).toEqual([]);
  // A renamed group is still there, so its journey stays under the new name.
  const rename: [string, string][] = [[spec('p1-23'), spec('p1-30')]];
  expect(change(['p1-21'], ['p1-21', 'p1-22', 'p1-30'], rename)).toEqual([lost]);
  expect(change(['p1-21', 'p1-30'], ['p1-21', 'p1-22', 'p1-30'], rename)).toEqual([]);
});

test('a new browser wait joins with its number, and an existing one only falls', () => {
  const list = registered('browser wait registry');
  const upload = (value: string): string => `export const UPLOAD_MS = ${value};\n`;
  const change = (current: string): string[] =>
    shrinkOnlyProblems(
      () => upload('60_000'),
      () => current,
      NO_RENAMES,
      [list],
    ).map((problem) => problem.replace(/^.*?\) /, ''));
  expect(change(upload('60_000') + 'export const EXPORT_MS = 30_000;\n')).toEqual([]);
  expect(change(upload('30_000'))).toEqual([]);
  expect(change(upload('60 * 1000 * 2'))).toEqual(['raised "UPLOAD_MS" from 60000 to 120000']);
  expect(change(upload('slowest()'))).toEqual([
    'replaced the ceiling 60000 of "UPLOAD_MS" with a value it cannot compare',
  ]);
  // The second constant of one statement, and a first number that later ones could not be held to.
  expect(change('export const EXPORT_MS = 30_000,\n  UPLOAD_MS = 90_000;\n')).toEqual([
    'raised "UPLOAD_MS" from 60000 to 90000',
  ]);
  expect(change(upload('60_000') + 'export const EXPORT_MS = slowest();\n')).toEqual(['gained "EXPORT_MS"']);
});

test('no list that guards the database, a permission or money lets an entry move', () => {
  const guarded = (list: ShrinkOnlyList): boolean =>
    /^(?:supabase|lib\/security|lib\/ai)\/|reviewed-set|forbidden-action|unclaimed-retry-keys|unchecked-member-reads|database-|effective-member|tenant-scope|read-error-visibility/.test(
      list.file,
    );
  expect(SHRINK_ONLY_LISTS.filter((list) => guarded(list) && list.movesWithFile).map(({ id }) => id)).toEqual(
    [
      // It shares its file with the failed reads, which stay; a refresh that hides a view guards nothing.
      'client refresh visibility breaches',
    ],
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
  const id = 'converted screen files';
  const page = 'app/ki/page.tsx';
  const [chat, panel] = ['components/chat.tsx', 'components/panel.tsx'];
  const base = { 'admin-ki': [page, chat], 'admin-start': [page.replace('ki', 'start')] };
  const held = [page, chat, 'app/start/page.tsx'];
  const start = { 'admin-start': base['admin-start'] };
  const change = (current: Tree, now: string[], renamed?: Record<string, string>) =>
    refused(id, [base, current], { held, now, ...(renamed && { renamed }) });
  const rest = [page, 'app/start/page.tsx'];
  // Deleted, or renamed with its entry.
  expect(change({ ...start, 'admin-ki': [page] }, rest)).toEqual([]);
  expect(change({ ...start, 'admin-ki': [page, panel] }, [...rest, panel], { [chat]: panel })).toEqual([]);
  // Still there, or renamed out of the rule.
  expect(change({ ...start, 'admin-ki': [page] }, held)).toEqual([`lost "admin-ki#${chat}"`]);
  expect(change({ ...start, 'admin-ki': [page] }, [...rest, panel], { [chat]: panel })).toEqual([
    `lost "admin-ki#${chat}"`,
  ]);
  // A screen leaves with its page. A file that outlives it stays held by another screen.
  const pageGone = ['app/start/page.tsx', chat];
  expect(change({ 'admin-start': [...base['admin-start'], chat] }, pageGone)).toEqual([]);
  expect(change(start, pageGone)).toEqual([`lost "admin-ki#${chat}"`]);
  expect(change(start, rest)).toEqual(['lost "admin-ki"', `lost "admin-ki#${page}"`]);
  // A renamed file stays with its own screen; another screen does not stand in for it.
  expect(
    change({ 'admin-ki': [page], 'admin-start': [...base['admin-start'], panel] }, [...rest, panel], {
      [chat]: panel,
    }),
  ).toEqual([`lost "admin-ki#${chat}"`]);
  // A file neither tree holds was never deleted.
  expect(
    refused(id, [{ 'admin-ki': [page, chat] }, { 'admin-ki': [page] }], { held: [page], now: [page] }),
  ).toEqual([`lost "admin-ki#${chat}"`]);
  // A route that moves is a rename: its screen stays, also when another screen lists all its files.
  expect(change(start, ['app/start/page.tsx', 'app/chat/page.tsx'], { [page]: 'app/chat/page.tsx' })).toEqual(
    ['lost "admin-ki"', `lost "admin-ki#${page}"`],
  );
  const moved = 'app/(list)/ki/page.tsx';
  expect(
    change({ 'admin-start': [...base['admin-start'], moved, chat] }, ['app/start/page.tsx', moved, chat], {
      [page]: moved,
    }),
  ).toEqual(['lost "admin-ki"', `lost "admin-ki#${page}"`, `lost "admin-ki#${chat}"`]);
});

test('a screen with several pages, or with none, leaves only when all of them are deleted', () => {
  const id = 'converted screen files';
  const [one, two] = ['app/a/page.tsx', 'app/b/page.tsx'];
  const [dialog, form] = ['components/dialog.tsx', 'components/form.tsx'];
  const leaves = (files: string[], now: string[], renamed?: Record<string, string>): boolean =>
    !refused(id, [{ screen: files, other: files }, { other: files }], {
      held: files,
      now,
      ...(renamed && { renamed }),
    }).includes('lost "screen"');
  expect(leaves([one, two], [])).toBe(true);
  expect(leaves([one, two], [two])).toBe(false);
  expect(leaves([one, dialog], [dialog])).toBe(true);
  expect(leaves([dialog, form], [])).toBe(true);
  expect(leaves([dialog, form], [form])).toBe(false);
  expect(leaves([dialog, form], ['components/panel.tsx'], { [dialog]: 'components/panel.tsx' })).toBe(false);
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
