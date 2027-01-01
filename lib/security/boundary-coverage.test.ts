// check:changed scans {app,components,hooks,lib}/**/*.{ts,tsx}
import { expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import exceptions from './boundary-coverage-exceptions.json';
import { refusedActions } from '@/lib/conventions/action-refusals';
import {
  actionModules,
  boundaryCoverage,
  idArgumentProblems,
  type ReadSource,
  type SourceFile,
} from '@/lib/conventions/boundary-coverage-scan';
import { MINIMUM_REASON_LENGTH } from '@/lib/conventions/register-reasons';

// Tier 2 for the boundary-test rule (docs/technical/security.md, "Add a
// Server Action or route handler", step 8). Every exported action of a 'use
// server' module is driven by a boundary fixture or test that imports its
// module and expects a refusal code from the action's own call (a foreign
// organization's id or a lower role): invalid input alone is no access test.
// lib/conventions/action-refusals.ts names the forms it reads. A boundary
// file is a test under lib/, or a fixture under lib/testing/fixtures/ that a
// test runs, which builds on action-boundary-world.ts or is named as a
// boundary, authorization or access check.
//
// boundary-coverage-exceptions.json holds the three other categories, and an
// entry that no longer applies fails. `selfScoped` are actions that act only on
// the session user's own rows, and this test proves each takes no id argument.
// `otherAnswer` are actions whose boundary file expects another answer than a
// refusal code: an empty list, or a code that also stands for other failures,
// a malformed argument included.
// `missing` lists, per module, the actions without a fixture yet and why; it
// only shrinks.

const repositoryRoot = resolve(import.meta.dir, '../..');

type ListedModule = { readonly reason: string; readonly actions: readonly string[] };
const SELF_SCOPED: Readonly<Record<string, string>> = exceptions.selfScoped;
const OTHER_ANSWER: Readonly<Record<string, ListedModule>> = exceptions.otherAnswer;
const MISSING: Readonly<Record<string, ListedModule>> = exceptions.missing;

function listFiles(root: string): string[] {
  const found: string[] = [];
  function visit(relative: string): void {
    for (const entry of readdirSync(resolve(repositoryRoot, relative), { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const path = `${relative}/${entry.name}`;
      if (entry.isDirectory()) visit(path);
      else if (/\.tsx?$/.test(entry.name)) found.push(path);
    }
  }
  visit(root);
  return found;
}

function read(path: string): SourceFile {
  return { path, text: readFileSync(resolve(repositoryRoot, path), 'utf8') };
}

const readSource: ReadSource = (path) => {
  const absolute = resolve(repositoryRoot, path);
  return existsSync(absolute) ? readFileSync(absolute, 'utf8') : null;
};

function listedKeys(list: Readonly<Record<string, ListedModule>>): string[] {
  return Object.entries(list).flatMap(([path, entry]) => entry.actions.map((action) => `${path}#${action}`));
}

test('every exported action has a boundary fixture, is proven self-scoped, or has a reviewed entry that only shrinks', () => {
  const product = ['app', 'components', 'hooks', 'lib']
    .flatMap(listFiles)
    .filter((path) => !path.startsWith('lib/testing/'))
    .map(read);
  const modules = actionModules(product);
  expect(modules.length).toBeGreaterThan(40);
  const tests = listFiles('lib').filter((path) => /\.test\.tsx?$/.test(path));
  const candidates = [...tests, ...listFiles('lib/testing/fixtures')].map(read);
  // This file names fixtures in its own messages and runs none.
  const runners = tests.filter((path) => path !== 'lib/security/boundary-coverage.test.ts');
  const runnerText = runners.map((path) => read(path).text).join('\n');
  const { driven, refused } = boundaryCoverage(modules, candidates, runnerText);
  const actions = modules.flatMap((actionModule) =>
    [...actionModule.actions.keys()].map((action) => `${actionModule.path}#${action}`),
  );
  const uncovered = actions.filter((key) => !refused.has(key) && !(key in SELF_SCOPED));
  const otherAnswer = listedKeys(OTHER_ANSWER);
  const missing = listedKeys(MISSING);
  expect(
    uncovered.filter((key) => !otherAnswer.includes(key) && !missing.includes(key)),
    "Copy lib/testing/fixtures/join-request-boundaries.ts: drive each of these actions on action-boundary-world.ts with a foreign id and a lower role, expect the refusal code at its own call in a form of lib/conventions/action-refusals.ts, and run the fixture from a test. An action on the caller's own rows only goes into selfScoped, and one whose tested refusal is another answer into otherAnswer.",
  ).toEqual([]);
  expect(
    otherAnswer.filter((key) => !uncovered.includes(key) || !driven.has(key)),
    'These actions now expect a refusal code, have no boundary file any more or are gone; remove them from boundary-coverage-exceptions.json "otherAnswer".',
  ).toEqual([]);
  expect(
    missing.filter((key) => !uncovered.includes(key)),
    'These actions now have a boundary fixture or are gone; remove them from boundary-coverage-exceptions.json "missing".',
  ).toEqual([]);
  expect(
    Object.keys(SELF_SCOPED).filter((key) => !actions.includes(key)),
    'These selfScoped actions are gone; remove their entry.',
  ).toEqual([]);
});

test('a self-scoped action takes no id argument, and every exception states its reason', () => {
  const problems = Object.keys(SELF_SCOPED).flatMap((key) => {
    const [path = '', action = ''] = key.split('#');
    const text = readSource(path);
    if (text === null) return [`${key}: the module is gone`];
    return idArgumentProblems({ path, text }, action, readSource).map((problem) => `${key}: ${problem}`);
  });
  expect(problems, 'A self-scoped action may take no id; drive it in a boundary fixture instead.').toEqual(
    [],
  );
  const shortReasons = [
    ...Object.entries(SELF_SCOPED).map(([key, reason]) => [key, reason] as const),
    ...[...Object.entries(OTHER_ANSWER), ...Object.entries(MISSING)].map(
      ([key, entry]) => [key, entry.reason] as const,
    ),
  ].filter(([, reason]) => reason.trim().length < MINIMUM_REASON_LENGTH);
  expect(shortReasons).toEqual([]);
});

test('planted coverage cases: an action without a fixture, and one with', () => {
  const modules = actionModules([
    {
      path: 'lib/widgets/actions.ts',
      text: "'use server';\nexport async function saveWidget(input: unknown) {}\nexport async function listWidgets() {}\nexport const archiveWidget = async () => {};\nasync function restoreWidget() {}\nexport { restoreWidget };\nexport type Widget = { name: string };\n",
    },
    { path: 'lib/widgets/helpers.ts', text: 'export function helper() {}\n' },
  ]);
  // Every value export form is an action; a type export is not.
  expect(modules.map(({ path, actions }) => [path, ...actions.keys()])).toEqual([
    ['lib/widgets/actions.ts', 'saveWidget', 'listWidgets', 'archiveWidget', 'restoreWidget'],
  ]);
  const fixture = (text: string, path = 'lib/testing/fixtures/widget-boundaries.ts'): SourceFile => ({
    path,
    text,
  });
  const drives =
    "import { installActionWorld } from './action-boundary-world';\nconst { saveWidget } = await import('@/lib/widgets/actions');\nassert.deepEqual(await saveWidget({ id: foreignId }), { success: false, error: 'not_authorized' });\n";
  const runner = "Bun.spawn([process.execPath, 'lib/testing/fixtures/widget-boundaries.ts'])";
  const save = 'lib/widgets/actions.ts#saveWidget';
  const coverage = (files: SourceFile[], runnerText = runner) => {
    const { driven, refused } = boundaryCoverage(modules, files, runnerText);
    return { driven: [...driven], refused: [...refused] };
  };
  expect(coverage([])).toEqual({ driven: [], refused: [] });
  // Per action: the driven action is covered, its sibling in the same module is not.
  expect(coverage([fixture(drives)])).toEqual({ driven: [save], refused: [save] });
  // Not run by any test, no refusal expected, or the action never driven: no coverage.
  expect(coverage([fixture(drives)], '')).toEqual({ driven: [], refused: [] });
  expect(coverage([fixture(drives.replace("'not_authorized'", "'saved'"))])).toEqual({
    driven: [save],
    refused: [],
  });
  expect(coverage([fixture("import '@/lib/widgets/actions';\nconst code = 'not_authorized';\n")])).toEqual({
    driven: [],
    refused: [],
  });
  // A commented-out assertion drives nothing, although the import stays.
  expect(coverage([fixture(drives.replace('assert.', '// assert.'))])).toEqual({ driven: [], refused: [] });
});

test('planted validation: a malformed argument proves no access check where validation may answer the same code', () => {
  const modules = actionModules([
    {
      path: 'lib/subscription/actions.ts',
      text: [
        "'use server';",
        'export async function startFurtherOrganizationCheckout(organizationId: string) {',
        '  const parsedOrganizationId = uuidSchema.safeParse(organizationId);',
        "  if (!parsedOrganizationId.success) return { success: false, error: 'not_a_member' };",
        '}',
        'export async function getWidgetByNumber(rawNumber: string) {',
        '  const parsedNumber = numberSchema.safeParse(rawNumber);',
        "  if (!parsedNumber.success) return { success: false, error: 'widget_not_found' };",
        '}',
        'export async function renameWidget(widgetId: string, name: string) {}',
      ].join('\n'),
    },
  ]);
  const refused = (call: string, error: string): string[] => {
    const text = [
      "import { installActionWorld, ORGANIZATION_B } from './action-boundary-world';",
      "const { startFurtherOrganizationCheckout, getWidgetByNumber, renameWidget } = await import('@/lib/subscription/actions');",
      `assert.deepEqual(await ${call}, { success: false, error: '${error}' });`,
    ].join('\n');
    const file = { path: 'lib/testing/fixtures/checkout-boundaries.ts', text };
    return [...boundaryCoverage(modules, [file], 'checkout-boundaries').refused];
  };
  expect(refused("startFurtherOrganizationCheckout('not-an-id')", 'not_a_member')).toEqual([]);
  expect(refused('startFurtherOrganizationCheckout(ORGANIZATION_B)', 'not_a_member')).toEqual([
    'lib/subscription/actions.ts#startFurtherOrganizationCheckout',
  ]);
  expect(refused("getWidgetByNumber('x')", 'widget_not_found')).toEqual([]);
  // A word is a valid name, and never a valid id.
  expect(refused("renameWidget(foreignId, 'Neu')", 'widget_not_found')).toEqual([
    'lib/subscription/actions.ts#renameWidget',
  ]);
  expect(refused("renameWidget('x', 'Neu')", 'widget_not_found')).toEqual([]);
});

test('planted refusals: a refusal code counts only at the action’s own call', () => {
  const refused = (...lines: string[]): string[] => {
    const text = [
      "const { saveWidget, listWidgets } = await import('@/lib/widgets/actions');",
      "const denied = { success: false, error: 'not_authorized' };",
      "const invalid = { success: false, error: 'invalid_input' };",
      ...lines,
    ].join('\n');
    const source = ts.createSourceFile('widget-boundaries.ts', text, ts.ScriptTarget.Latest, true);
    const noWords: ReadonlySet<number> = new Set();
    const actions = new Map([
      ['saveWidget', noWords],
      ['listWidgets', noWords],
    ]);
    return [...refusedActions(source, actions)].toSorted();
  };
  // Invalid input only, although the file refuses another action.
  expect(
    refused(
      "assert.deepEqual(await saveWidget('x'), invalid);",
      'assert.deepEqual(await listWidgets(), denied);',
    ),
  ).toEqual(['listWidgets']);
  // The same inside one test body, and as two rows of one table.
  expect(
    refused(
      "test('widgets', async () => {",
      "  const saved = await saveWidget('x');",
      '  expect(saved).toEqual(invalid);',
      '  const listed = await listWidgets();',
      "  expect(listed.error).toBe('not_authorized');",
      '});',
    ),
  ).toEqual(['listWidgets']);
  expect(
    refused(
      "for (const [call, error] of [[() => saveWidget('x'), 'invalid_input'], [() => listWidgets(), 'widget_not_found']])",
      '  assert.deepEqual(await call(), { success: false, error });',
    ),
  ).toEqual(['listWidgets']);
  // An action whose result is another action's input.
  expect(
    refused('const list = await listWidgets();', 'assert.deepEqual(await saveWidget(list.first), denied);'),
  ).toEqual(['saveWidget']);
  // One row picked from a table says nothing about the others.
  expect(
    refused(
      "const calls = [() => saveWidget('x'), () => listWidgets()];",
      'assert.deepEqual(await calls[1](), denied);',
    ),
  ).toEqual([]);
  // A group of answers, compared at once or destructured first, names no single answer.
  expect(
    refused(
      'assert.deepEqual(await Promise.all([saveWidget(foreignId), listWidgets()]), [invalid, denied]);',
      'const [saved, listed] = await Promise.all([saveWidget(foreignId), listWidgets()]);',
      'assert.deepEqual(saved, invalid);',
      'assert.deepEqual(listed, denied);',
    ),
  ).toEqual([]);
  // A table whose refusal column is never compared, and one whose calls never run.
  const rows = "const rows = [[() => saveWidget(foreignId), 'not_authorized']];";
  expect(refused(rows, 'for (const [call] of rows) assert.equal((await call()).success, false);')).toEqual(
    [],
  );
  expect(refused(rows)).toEqual([]);
  // A property of an object of failures, and a comparison that expects anything but the refusal.
  expect(
    refused(
      'const errors = { invalid, denied };',
      'assert.deepEqual(await saveWidget(foreignId), errors.invalid);',
      'assert.deepEqual(await listWidgets(), errors.denied);',
    ),
  ).toEqual([]);
  expect(
    refused(
      'assert.notDeepEqual(await saveWidget(foreignId), denied);',
      'expect(await listWidgets()).not.toEqual(denied);',
    ),
  ).toEqual([]);
  // An assertion that may not run, or whose failure is caught.
  expect(
    refused(
      'if (slow) assert.deepEqual(await saveWidget(foreignId), denied);',
      'try { assert.deepEqual(await listWidgets(), denied); } catch {}',
    ),
  ).toEqual([]);
  // A row that the loop may skip.
  expect(
    refused(
      "for (const [name, call] of [['save', () => saveWidget(foreignId)]]) {",
      "  if (name === 'save') continue;",
      '  assert.deepEqual(await call(), denied);',
      '}',
    ),
  ).toEqual([]);

  const both = ['listWidgets', 'saveWidget'];
  // Each answer compared on its own, by its code or as a whole.
  expect(
    refused(
      'const saved = await saveWidget(foreignId);',
      "assert.equal(saved.error, 'not_authorized');",
      'try { expect(await listWidgets()).toEqual(denied); } finally { stop(); }',
    ),
  ).toEqual(both);
  // A table of cases in a loop, and the same table with an own answer per row.
  expect(
    refused(
      'for (const call of [() => saveWidget(foreignId), listWidgets]) {',
      '  assert.deepEqual(await call(), denied);',
      '}',
    ),
  ).toEqual(both);
  expect(
    refused(
      "const cases = [['save', () => saveWidget(foreignId), 'widget_not_found'], ['list', listWidgets, 'update_failed']];",
      'for (const [name, call] of cases) await assertRefused(world, [[name, call]], denied);',
    ),
  ).toEqual(both);
  // A helper that receives the action and the refusal, and one that holds the refusal itself.
  expect(
    refused(
      "await assertRefused(world, [['save', () => saveWidget(foreignId)], ['list', () => listWidgets()]], denied, 'none');",
    ),
  ).toEqual(both);
  expect(
    refused(
      'async function assertDenied(call) { assert.deepEqual(await call(), denied); }',
      'const save = (id) => saveWidget({ id });',
      'await assertDenied(() => save(foreignId));',
      'await assertDenied(listWidgets);',
    ),
  ).toEqual(both);
});

test('planted self-scope proofs: an id parameter, an id property or schema, and a type that cannot be proven', () => {
  const files: Record<string, string> = {
    'lib/widgets/schemas.ts':
      "import { z } from '@/lib/zod';\nexport const prefsSchema = z.object({ columns: z.array(z.enum(['a', 'b'])) });\nexport type Prefs = z.infer<typeof prefsSchema>;\nexport const ownerSchema = z.object({ ownerId: z.string() });\nexport const codeSchema = z.object({ code: uuidSchema });\n",
    'lib/widgets/actions.ts': [
      "'use server';",
      "import { codeSchema, ownerSchema, type Prefs } from './schemas';",
      'type Profile = { firstName: string; lastName: string };',
      'export async function signOut() {}',
      'export async function saveProfile(input: Profile) {}',
      'export async function savePrefs(input: Prefs) {}',
      'export async function readWidget(widgetIdInput: string) {}',
      'export async function saveOwner(input: { name: string; teamIds: string[] }) {}',
      'export async function saveOwnerBySchema(input: z.infer<typeof ownerSchema>) {}',
      'export async function redeem(input: z.infer<typeof codeSchema>) {}',
      'export async function saveAnything(input: unknown) {}',
      'export async function saveForm(form: FormData) {}',
      'export async function saveCode(input: z.infer<typeof inlineUuid>) {}',
      'export async function saveBuilt(input: z.infer<typeof built>) {}',
      'export async function saveRows(input: { rows: unknown[] }) {}',
      'export async function saveMember(input: { member_id: string }) {}',
      "export async function saveQuoted(input: { 'organization_id': string }) {}",
      'export async function saveWrapped(input: WithId<typeof ownerSchema>) {}',
      'interface Settings { name: string; columns: string[] }',
      'export async function saveSettings(input: Settings) {}',
      'const inlineUuid = z.object({ code: z.string().uuid() });',
      'function buildSchema() { return z.object({ recordId: uuidSchema }); }',
      'const built = buildSchema();',
    ].join('\n'),
  };
  const readPlanted: ReadSource = (path) => files[path] ?? null;
  const file = { path: 'lib/widgets/actions.ts', text: files['lib/widgets/actions.ts'] ?? '' };
  const problems = (action: string): string[] => idArgumentProblems(file, action, readPlanted);
  expect(problems('signOut')).toEqual([]);
  expect(problems('saveProfile')).toEqual([]);
  expect(problems('savePrefs')).toEqual([]);
  expect(problems('readWidget')).toEqual(['parameter widgetIdInput is an id']);
  expect(problems('saveOwner')).toEqual(['property teamIds is an id']);
  expect(problems('saveOwnerBySchema')).toEqual(['property ownerId is an id']);
  expect(problems('redeem')).toEqual(['uuidSchema parses an id']);
  expect(problems('saveAnything')).toEqual(['unknown cannot be proven free of ids']);
  expect(problems('saveForm')).toEqual(['FormData cannot be resolved inside the repository']);
  expect(problems('saveCode')).toEqual(['z.string().uuid parses an id']);
  expect(problems('saveBuilt')).toEqual(['buildSchema() builds the value and cannot be proven free of ids']);
  expect(problems('saveRows')).toEqual(['unknown cannot be proven free of ids']);
  expect(problems('saveMember')).toEqual(['property member_id is an id']);
  expect(problems('saveQuoted')).toEqual(['property organization_id is an id']);
  expect(problems('saveWrapped')).toEqual(['WithId cannot be resolved inside the repository']);
  expect(problems('saveSettings')).toEqual([]);
  expect(problems('missing')).toEqual(['missing is not an exported function of lib/widgets/actions.ts']);
});
