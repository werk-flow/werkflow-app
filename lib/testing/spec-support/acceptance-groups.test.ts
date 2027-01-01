// Rule test: every rendered acceptance capture runs in exactly one registered group, every open set file is loaded into exactly one group, and a group's spec imports only the dialog openers its captures use.
// check:changed scans {app,components,hooks,lib,tests,scripts,supabase,public,eslint-rules}/** packages/**/*.test.{ts,tsx,mjs} apps/mobile/src/**/*.test.{ts,tsx}
import { expect, test } from 'bun:test';
import { Glob } from 'bun';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  INVENTORY_ROUNDS,
  OPENER_GROUPS,
  ROUND_GROUPS,
  roundCaptures,
  type AcceptanceSet,
} from '../../../tests/audit/support/acceptance-rounds';
import { acceptanceSetFiles, acceptanceSets } from '../../../tests/audit/support/acceptance-sets';
import { sourceImportGraph, UNKNOWN_IMPORT_DEPENDENCY } from '../evidence/group-evidence';
import { testExecutionClosure } from '../evidence/group-qualification';
import { PAGE_TAB_SETS, type PageTabSet } from '../selection/page-tab-inventory';
import { getTestGroups } from '../selection/test-groups';

const ROOT = resolve(import.meta.dir, '../../..');
const SUPPORT = 'tests/audit/support';
const specOf = (group: string): string => `tests/audit/visual/acceptance-${group}.spec.ts`;

/** The test titles of a set's captures, as the specs build them. */
function titles(sets: readonly AcceptanceSet[]): string[] {
  return sets.flatMap((set) =>
    [...set.captures, ...set.standalone].map((capture) => `@ACCEPT ${set.id} ${capture.id}`),
  );
}

/** The groups beside the rounds: the open sets, and every screen with the made-up company's data. */
const OTHER_GROUPS = ['sets', 'company'];
const SPECS = [...ROUND_GROUPS, ...OTHER_GROUPS].map(specOf);
const SET_FILES = acceptanceSetFiles().map((file) => `${SUPPORT}/acceptance-sets/${file}`);
const FILES = [
  'app',
  'components',
  'hooks',
  'lib',
  'tests',
  'scripts',
  'supabase',
  'public',
  'eslint-rules',
].flatMap((directory) =>
  [...new Glob('**/*').scanSync({ cwd: join(ROOT, directory), onlyFiles: true })].map(
    (file) => `${directory}/${file.replaceAll('\\', '/')}`,
  ),
);
/** Every source file, so an import resolves as it does for selection; only what the specs and set files reach is parsed. */
const GRAPH = sourceImportGraph(ROOT, FILES, [...SPECS, ...SET_FILES]);

/** The test code a spec executes, by selection's own rule (group-qualification.ts). */
function executionInputs(spec: string): Set<string> {
  const reached = testExecutionClosure(GRAPH, FILES, [spec]);
  // An import selection cannot resolve widens a group to all test support.
  expect(GRAPH.get(spec)?.includes(UNKNOWN_IMPORT_DEPENDENCY), `${spec} imports an unresolved module`).toBe(
    false,
  );
  for (const file of reached) {
    // JSON imports are terminal data inputs, not parsed source modules.
    if (file.endsWith('.json')) continue;
    expect(GRAPH.get(file)?.includes(UNKNOWN_IMPORT_DEPENDENCY), `${file} imports an unresolved module`).toBe(
      false,
    );
  }
  return reached;
}

test('every acceptance group is registered with its own spec file', () => {
  const registered = getTestGroups(ROOT).filter((group) => group.id.startsWith('audit:visual:acceptance'));
  expect(Object.fromEntries(registered.map((group) => [group.id, group.files]))).toEqual(
    Object.fromEntries(
      [...ROUND_GROUPS, ...OTHER_GROUPS].map((group) => [
        `audit:visual:acceptance:${group}`,
        [specOf(group)],
      ]),
    ),
  );
});

test('every capture of an inventory round runs in exactly one group, and no title repeats', () => {
  const grouped = ROUND_GROUPS.flatMap((group) => {
    const groupTitles = titles(roundCaptures(group));
    expect(groupTitles.length, group).toBeGreaterThan(0);
    return groupTitles;
  });
  expect(grouped.toSorted()).toEqual(titles(INVENTORY_ROUNDS).toSorted());
  // A focused run greps by set, so an open set never shares its id with a round.
  const all = [...grouped, ...titles(acceptanceSets())];
  expect(new Set(all).size).toBe(all.length);
});

test('the group without openers reaches only the step modules every page needs', () => {
  // A step module added here reaches every group again, as the former `steps/work.ts` did through time-tracking and personnel.
  const steps = 'tests/golden/support/steps/';
  expect(
    [...executionInputs(specOf('pages'))]
      .filter((file) => file.startsWith(steps))
      .map((file) => file.slice(steps.length))
      .toSorted(),
  ).toEqual(['interaction.ts', 'service-area.ts', 'shared.ts', 'time-area.ts', 'time-clock.ts']);
});

test('a group reaches only the opener module of its name, which holds every opener it captures', () => {
  for (const group of ROUND_GROUPS) {
    const reached = executionInputs(specOf(group));
    const own = OPENER_GROUPS.some((candidate) => candidate === group)
      ? [`${SUPPORT}/dialog-openers/${group}.ts`]
      : [];
    expect(
      [...reached].filter((file) => file.startsWith(`${SUPPORT}/dialog-openers`)),
      `${specOf(group)} imports only its own openers`,
    ).toEqual(own);
    // The open sets change with every change that adds a capture.
    for (const file of [`${SUPPORT}/acceptance-sets.ts`, ...SET_FILES])
      expect(reached.has(file), `${specOf(group)} reaches ${file}`).toBe(false);
    expect(reached.has(`${SUPPORT}/standalone-sessions.ts`), group).toBe(group === 'standalone');
    const source = own[0] ? readFileSync(join(ROOT, own[0]), 'utf8') : '';
    for (const capture of roundCaptures(group).flatMap((set) => set.captures))
      if (capture.view.kind === 'dialog')
        expect(source, `${own[0]} holds ${capture.view.opener}`).toContain(`  '${capture.view.opener}': `);
  }
});

test('every open set file holds one set named after it, and the sets group executes every file', () => {
  expect(acceptanceSets().map((set) => `${SUPPORT}/acceptance-sets/${set.id}.ts`)).toEqual(
    SET_FILES.toSorted(),
  );
  const sets = executionInputs(specOf('sets'));
  for (const file of SET_FILES) expect(sets.has(file), `the sets group executes ${file}`).toBe(true);
  // A set file seeds only its own records: no set file imports another.
  for (const file of SET_FILES)
    expect(
      (GRAPH.get(file) ?? []).filter((dependency) => SET_FILES.includes(dependency)),
      `${file} imports another set`,
    ).toEqual([]);
});

test('an open set captures only tabs that its page has', () => {
  // The run of a PR that renames a tab can leave the sets group out, so this fails in that PR instead.
  const pages: readonly PageTabSet[] = PAGE_TAB_SETS;
  for (const set of acceptanceSets())
    for (const { id, route, view } of set.captures)
      if (view.kind === 'tab')
        expect(
          pages.filter((page) => page.route === route).flatMap((page) => page.tabs),
          `${set.id} ${id}: tabs of ${route}`,
        ).toContain(view.value);
});

/**
 * The sets group runs every open set in one browser job. 87 set files that outlived their reviews took
 * it past 25 min and the date look-ahead's shard past its 45 min timeout (werk-flow/werkflow-app#760).
 */
const MAX_OPEN_SETS = 15;

test(`at most ${MAX_OPEN_SETS} set files exist, so the sets group stays short`, () => {
  expect(
    SET_FILES.length,
    `${SET_FILES.length} set files under acceptance-sets/: delete each set whose review has ended, as docs/technical/standards-audit.md ("Captures") defines it`,
  ).toBeLessThanOrEqual(MAX_OPEN_SETS);
});

test('without an open set, the directory is absent and the sets are empty', () => {
  expect(acceptanceSetFiles(join(ROOT, 'tests/audit/support/no-such-directory'))).toEqual([]);
});
