// The component areas of a change narrow to the specs it can affect, or run whole when a
// comparison of the contract builds cannot see the change (component-specs.ts).
import { expect, test } from 'bun:test';
import { UNKNOWN_IMPORT_DEPENDENCY } from '../evidence/group-evidence';
import { narrowComponents, wholeAreasReason, withSpecs } from './component-specs';

const RUNNER = 'tests/ui-contracts/run.ts';
const GRAPH = new Map<string, readonly string[]>([
  [RUNNER, ['tests/ui-contracts/bundle.ts', 'lib/testing/runner/command-log.ts']],
  ['tests/ui-contracts/bundle.ts', ['tests/ui-contracts/replacements.ts']],
]);
const reasonFor = (
  changedFiles: string[] | undefined,
  more: Partial<Parameters<typeof wholeAreasReason>[0]> = {},
) =>
  wholeAreasReason({
    graph: GRAPH,
    changedFiles,
    lintOnly: [],
    fullReason: undefined,
    toolingReason: undefined,
    ...more,
  });

test('a change to components, fixtures, styles or the replacement rules can be narrowed', () => {
  expect(
    reasonFor([
      'components/ui/button.tsx',
      'app/globals.css',
      'tests/ui-contracts/fixture.tsx',
      'tests/ui-contracts/replacements.ts',
      'tests/ui-contracts/work-board.spec.ts',
    ]),
  ).toBeUndefined();
});

test('a change the two builds cannot show keeps every area whole', () => {
  for (const file of [
    'bun.lock',
    'package.json',
    'packages/contracts/package.json',
    'bunfig.toml',
    'tsconfig.json',
    'patches/next.patch',
    RUNNER,
    'tests/ui-contracts/bundle.ts',
    'tests/ui-contracts/playwright.config.ts',
    'lib/testing/runner/command-log.ts',
  ])
    expect(reasonFor(['components/a.tsx', file]), file).toContain(file);
  expect(reasonFor(undefined)).toContain('could not be read');
  expect(reasonFor([], { fullReason: 'nightly' })).toBe('nightly');
  expect(reasonFor([], { toolingReason: 'tooling' })).toBe('tooling');
  expect(reasonFor([], { graph: new Map([[RUNNER, [UNKNOWN_IMPORT_DEPENDENCY]]]) })).toContain('unresolved');
});

test('a dependency file that moved only lint or type packages keeps the areas narrow', () => {
  expect(reasonFor(['bun.lock', 'package.json'], { lintOnly: ['bun.lock', 'package.json'] })).toBeUndefined();
});

const GROUPS = [
  { id: 'ui:contracts:work', kind: 'ui', files: ['a.spec.ts', 'b.spec.ts', 'c.spec.ts', 'd.spec.ts'] },
  { id: 'ui:contracts:sales', kind: 'ui', files: ['e.spec.ts', 'f.spec.ts'] },
  { id: 'ui:contracts:shell', kind: 'ui', files: ['g.spec.ts', 'h.spec.ts'] },
  { id: 'golden:p1-01', kind: 'golden', files: ['a.spec.ts'] },
] as const;

test('an area runs its affected specs, whole when that is all of them, and not at all without one', () => {
  const narrowed = narrowComponents({
    components: ['ui:contracts:work', 'ui:contracts:sales', 'ui:contracts:shell'],
    groups: GROUPS,
    affected: new Set(['a.spec.ts', 'e.spec.ts', 'f.spec.ts']),
    durations: {
      source: 'test',
      defaultSeconds: 60,
      groups: { 'ui:contracts:work': 400, 'ui:contracts:sales': 300, 'golden:p1-01': 90 },
      componentTests: {},
    },
    testsIn: (specs) => specs.length * 10,
  });
  expect(narrowed.components).toEqual(['ui:contracts:work', 'ui:contracts:sales']);
  expect(narrowed.specs).toEqual({ 'ui:contracts:work': ['a.spec.ts'] });
  // A quarter of the tests, after the bundle and the browser start.
  expect(narrowed.durations.groups).toEqual({
    'ui:contracts:work': 130,
    'ui:contracts:sales': 300,
    'golden:p1-01': 90,
  });
});

test('an area runs whole when --specs cannot carry the name of an affected spec', () => {
  const files = ['a,b.spec.ts', 'c.spec.ts'];
  const narrowed = narrowComponents({
    components: ['ui:contracts:work'],
    groups: [{ id: 'ui:contracts:work', kind: 'ui', files }],
    affected: new Set(['a,b.spec.ts']),
    durations: { source: 'test', defaultSeconds: 60, groups: {}, componentTests: {} },
    testsIn: (specs) => specs.length,
  });
  expect(narrowed.components).toEqual(['ui:contracts:work']);
  expect(narrowed.specs).toEqual({});
});

test('--specs narrows the component groups that hold a named spec, and refuses an unknown one', () => {
  expect(withSpecs(GROUPS, ['b.spec.ts', 'a.spec.ts']).map(({ files }) => files.length)).toEqual([
    2, 2, 2, 1,
  ]);
  expect(withSpecs(GROUPS, [])).toEqual([...GROUPS]);
  expect(() => withSpecs(GROUPS, ['gone.spec.ts'])).toThrow('no component group holds gone.spec.ts');
});
