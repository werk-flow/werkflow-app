// Rule test: a phone flow keeps its screen and its device test on Android and iOS
// (docs/technical/architecture.md, "Run the app on a device"; werk-flow/werkflow-planning#699).
// check:changed scans apps/mobile/e2e/flows/** apps/mobile/src/**/*.{ts,tsx}
import { expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { z } from 'zod';
import { FIELD_FLOWS, type FieldFlow } from '../../apps/mobile/e2e/field-flows';
import { readWorkflow } from '../testing/ci-workflow';
import { codeImportedFiles } from './module-specifier';
import { repositoryRoot } from './product-sources';

// What it cannot see: a row deleted together with its flow file and screens, whether an assertion proves
// what the row says, and a testID two screens share. Review owns those.

const commandsSchema = z.array(z.union([z.string(), z.record(z.string(), z.unknown())]));
type Commands = z.infer<typeof commandsSchema>;
const flowSchema = z.tuple([z.looseObject({ tags: z.array(z.string()) }), commandsSchema]);
/** Commands in the flow itself that run always or on one platform; any other condition may skip them. */
const inlineFlowSchema = z.looseObject({
  when: z.strictObject({ platform: z.string() }).optional(),
  commands: commandsSchema,
  optional: z.literal(false).optional(),
});
const selectorSchema = z.union([
  z.string().transform((text) => ({ text, id: undefined })),
  z.looseObject({ id: z.string().optional(), optional: z.literal(false).optional() }),
]);
type Selector = { id?: string | undefined };
const waitSchema = z.looseObject({ visible: selectorSchema, optional: z.literal(false).optional() });

/**
 * What the flow's own commands must see on `platform`. The steps it shares with other flows count for
 * nothing, and neither does assertNotVisible, which an empty screen passes.
 */
function seenOn(platform: string, commands: Commands): Selector[] {
  return commands.flatMap((command): Selector | Selector[] => {
    if (typeof command === 'string') return [];
    const inline = inlineFlowSchema.safeParse(command.runFlow).data;
    if (inline)
      return (inline.when?.platform.toLowerCase() ?? platform) === platform
        ? seenOn(platform, inline.commands)
        : [];
    return (
      selectorSchema.safeParse(command.assertVisible).data ??
      waitSchema.safeParse(command.extendedWaitUntil).data?.visible ??
      []
    );
  });
}

type Tree = {
  rows: Readonly<Record<string, FieldFlow>>;
  /** Each route file with the code of itself and of the app's modules it imports. */
  routes: ReadonlyMap<string, string>;
  /** Everything in the folder Maestro runs. */
  files: ReadonlyMap<string, string>;
};

function rowProblems(id: string, row: FieldFlow, { routes, files }: Tree): string[] {
  const problems: string[] = [];
  const seen = row.flows.map((name) => {
    const text = files.get(name);
    if (text === undefined) problems.push(`${id}: e2e/flows/ has no ${name}`);
    const flow = flowSchema.safeParse(text === undefined ? undefined : Bun.YAML.parse(text)).data;
    if (text !== undefined && flow?.[0].tags.join() !== id)
      problems.push(`${id}: the only tag of ${name} must be ${id}`);
    return { name, commands: flow?.[1] ?? [] };
  });
  const screens = Object.entries(row.screens);
  if (screens.length === 0) problems.push(`${id}: names no screen`);
  for (const [route, screen] of screens)
    if (!routes.has(route)) problems.push(`${id}: src/app/ has no ${route}`);
    else if (!routes.get(route)?.includes(`testID: "${screen}"`))
      problems.push(`${id}: ${route} shows no ${screen}`);
  for (const platform of row.platforms) {
    for (const { name, commands } of seen)
      if (files.has(name) && seenOn(platform, commands).length === 0)
        problems.push(`${id}: ${name} asserts nothing visible on ${platform}`);
    const ids = seen.flatMap(({ commands }) => seenOn(platform, commands)).map((selector) => selector.id);
    for (const [, screen] of screens)
      if (!ids.includes(screen)) problems.push(`${id}: no flow asserts ${screen} on ${platform}`);
  }
  return problems;
}

function mapProblems(tree: Tree): string[] {
  const named = Object.values(tree.rows).flatMap((row) => row.flows);
  const screens = Object.values(tree.rows).flatMap((row) => Object.keys(row.screens));
  return [
    ...Object.entries(tree.rows).flatMap(([id, row]) => rowProblems(id, row, tree)),
    ...[...tree.files.keys()]
      .filter((name) => !named.includes(name))
      .map((name) => `e2e/flows/${name} is in no row`),
    // A layout frames the screens of its folder. Every other route file is one.
    ...[...tree.routes.keys()]
      .filter((route) => basename(route) !== '_layout.tsx' && !screens.includes(route))
      .map((route) => `src/app/${route} is in no row`),
  ];
}

const SOURCES = join(repositoryRoot, 'apps/mobile/src');
const FLOWS = join(repositoryRoot, 'apps/mobile/e2e/flows');
const transpiler = new Bun.Transpiler({ loader: 'tsx' });
/** A module's code without its comments and types, where `testID="x"` reads `testID: "x"`. */
const codeOf = (file: string): string => transpiler.transformSync(readFileSync(join(SOURCES, file), 'utf8'));

function readTree(): Tree {
  const routes = readdirSync(join(SOURCES, 'app'), { recursive: true, encoding: 'utf8' })
    .filter((route) => route.endsWith('.tsx'))
    .map((route): [string, string] => {
      const file = `app/${route}`;
      const imported = codeImportedFiles(file, readFileSync(join(SOURCES, file), 'utf8'), SOURCES);
      return [
        route,
        [file, ...imported.filter((module) => existsSync(join(SOURCES, module)))].map(codeOf).join('\n'),
      ];
    });
  const files = readdirSync(FLOWS, { withFileTypes: true }).map((entry): [string, string] => [
    entry.name,
    entry.isFile() ? readFileSync(join(FLOWS, entry.name), 'utf8') : '',
  ]);
  return { rows: FIELD_FLOWS, routes: new Map(routes), files: new Map(files) };
}

const tree = readTree();
/** What a change of the real app adds: what is broken anyway fails only the test of the real map. */
const problemsOf = (change: Partial<Tree>): string[] => {
  const before = mapProblems(tree);
  return mapProblems({ ...tree, ...change }).filter((problem) => !before.includes(problem));
};
const without = (map: ReadonlyMap<string, string>, key: string): Map<string, string> =>
  new Map([...map].filter(([name]) => name !== key));

test('every phone flow of the map has its screens and an asserting Maestro flow on both platforms', () => {
  expect(Object.keys(tree.rows)).not.toEqual([]);
  expect(
    mapProblems(tree),
    'Correct the row in apps/mobile/e2e/field-flows.ts, or bring back the screen or flow it names.',
  ).toEqual([]);
});

test('a flow, a route or a screen taken from the real app fails its row', () => {
  expect(problemsOf({ files: without(tree.files, 'session-kept.yaml') })).toEqual([
    'E16-F02: e2e/flows/ has no session-kept.yaml',
  ]);
  expect(problemsOf({ routes: without(tree.routes, 'zeit/index.tsx') })).toEqual([
    'E16-F01: src/app/ has no zeit/index.tsx',
  ]);
  expect(problemsOf({ routes: new Map([...tree.routes, ['_layout.tsx', '']]) })).toEqual([
    'E16-F02: _layout.tsx shows no screen-anmelden',
  ]);
});

const sample = (commands: string, { tag = 'X-F01', screen = true } = {}): string[] =>
  mapProblems({
    rows: {
      'X-F01': {
        does: 'Opens a page',
        platforms: ['android', 'ios'],
        screens: screen ? { 'x.tsx': 'screen-x' } : {},
        flows: ['x.yaml'],
      },
    },
    routes: new Map([['x.tsx', 'testID: "screen-x"']]),
    files: new Map([['x.yaml', `appId: x\ntags:\n  - ${tag}\n---\n${commands}`]]),
  });
const SEEN = '- assertVisible:\n    id: screen-x\n';

test('a wrong tag, a second tag and a row without a screen fail', () => {
  expect(sample(SEEN)).toEqual([]);
  for (const tag of ['X-F02', 'X-F01\n  - smoke'])
    expect(sample(SEEN, { tag })).toEqual(['X-F01: the only tag of x.yaml must be X-F01']);
  expect(sample(SEEN, { screen: false })).toContain('X-F01: names no screen');
});

test('what Maestro would run or skip outside the map fails: another file, a folder, a config', () => {
  for (const name of ['new.yaml', 'old.yml', 'config.yaml', 'folder'])
    expect(problemsOf({ files: new Map([...tree.files, [name, '']]) })).toEqual([
      `e2e/flows/${name} is in no row`,
    ]);
});

test('a screen no row names fails, and a layout is no screen', () => {
  for (const [route, problems] of [
    ['mehr/probe.tsx', ['src/app/mehr/probe.tsx is in no row']],
    ['probe/_layout.tsx', []],
  ] as const)
    expect(problemsOf({ routes: new Map([...tree.routes, [route, '']]) })).toEqual([...problems]);
});

test('an assertion counts only where it must run and must see something', () => {
  const nothingOn = (platform: string): string[] => [
    `X-F01: x.yaml asserts nothing visible on ${platform}`,
    `X-F01: no flow asserts screen-x on ${platform}`,
  ];
  for (const commands of [
    '- tapOn: Mehr\n',
    '# - assertVisible: Mehr\n- launchApp\n',
    '- assertNotVisible:\n    id: screen-x\n',
    '- assertVisible:\n    id: screen-x\n    optional: true\n',
    '- extendedWaitUntil:\n    notVisible:\n      id: screen-x\n',
    // A shared step asserts for every flow that uses it, so it proves none of them.
    '- runFlow: ../steps/signed-in.yaml\n',
    '- runFlow:\n    when:\n      visible: Mehr\n    commands:\n      - assertVisible:\n          id: screen-x\n',
  ])
    expect(sample(commands), commands).toEqual([...nothingOn('android'), ...nothingOn('ios')]);
  expect(
    sample(
      '- runFlow:\n    when:\n      platform: Android\n    commands:\n      - assertVisible:\n          id: screen-x\n',
    ),
  ).toEqual(nothingOn('ios'));
  expect(sample('- extendedWaitUntil:\n    visible:\n      id: screen-x\n    timeout: 60000\n')).toEqual([]);
  // Seeing something is not seeing the screen.
  expect(sample('- assertVisible: Mehr\n')).toEqual([
    'X-F01: no flow asserts screen-x on android',
    'X-F01: no flow asserts screen-x on ios',
  ]);
});

// "CI ran it on both platforms" needs no report: Maestro gets the whole folder on each platform, and
// its failure ends the job. These lines of run.ts carry that; a filter or a lost platform changes one.
const RUNS_EVERY_FLOW = [
  "logged(name, MAESTRO, [ ...['--device', id, 'test', '--test-output-dir', results], ...['-e', `APP_ID=${applicationId}`, path], ]);",
  "const runFlows = (name: string): void => void maestro(name, flow ? resolve(flow) : join(import.meta.dir, 'flows'));",
  "if (platform === 'ios') runFlows('flows'); else {",
  "for (const bar of ['three-buttons', 'gestures'] as const) { await setButtonBar(id, bar); runFlows(`flows-${bar}`); }",
  'if (ran.status !== 0) {',
];
const lostLines = (source: string): string[] =>
  RUNS_EVERY_FLOW.filter((line) => !source.replace(/\s+/g, ' ').includes(line));

test('both device jobs run every flow of the folder and fail with Maestro', () => {
  const run = readFileSync(join(repositoryRoot, 'apps/mobile/e2e/run.ts'), 'utf8');
  expect(lostLines(run)).toEqual([]);
  expect(lostLines(run.replace("id, 'test',", "id, 'test', '--include-tags', 'E16-F01',"))).toHaveLength(1);
  expect(lostLines(run.replace("runFlows('flows')", 'undefined'))).toHaveLength(1);
  expect(lostLines(run.replace("join(import.meta.dir, 'flows')", "'flows/shell.yaml'"))).toHaveLength(1);
  // Neither the nightly's workflow nor a landing's job names one flow.
  const nightly = readWorkflow('mobile.yml');
  for (const platform of ['android', 'ios'])
    expect(nightly.step(platform, 'Build the app and run its flows')).toEqual({
      name: 'Build the app and run its flows',
      run: `bun apps/mobile/e2e/run.ts ${platform}`,
    });
  expect(readFileSync(join(repositoryRoot, 'scripts/ci/job.ts'), 'utf8')).toContain(
    "[[process.execPath, ['apps/mobile/e2e/run.ts', job]]]",
  );
});
