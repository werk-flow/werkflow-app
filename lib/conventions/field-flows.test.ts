// Rule test: a phone flow keeps its screen and its device test on Android and iOS
// (docs/technical/architecture.md, "Run the app on a device"; werk-flow/werkflow-planning#699).
// check:changed scans apps/mobile/e2e/flows/** apps/mobile/src/** apps/mobile/e2e/steps/** apps/mobile/e2e/updates/**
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
      problems.push(`${id}: ${route} or a module it imports must contain testID="${screen}" written out`);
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
  const named: string[] = Object.values(tree.rows).flatMap((row) => row.flows);
  const screens = Object.values(tree.rows).flatMap((row) => Object.keys(row.screens));
  return [
    ...Object.entries(tree.rows).flatMap(([id, row]) => rowProblems(id, row, tree)),
    ...[...tree.files.keys()]
      .filter((name) => !named.includes(name))
      .map((name) => `e2e/flows/${name} is in no row`),
    // A layout frames the screens of its folder. Every other route file is one.
    ...[...tree.routes.keys()]
      .filter((route) => basename(route) !== '_layout.tsx' && !screens.includes(route))
      .map((route) => `src/app/${route} ${route.endsWith('.tsx') ? 'is in no row' : 'must end in .tsx'}`),
  ];
}

const SOURCES = join(repositoryRoot, 'apps/mobile/src');
const FLOWS = join(repositoryRoot, 'apps/mobile/e2e/flows');
const transpiler = new Bun.Transpiler({ loader: 'tsx' });
/** A module's code without its comments and types, where `testID="x"` reads `testID: "x"`. */
const codeOf = (file: string): string =>
  transpiler.transformSync(readFileSync(join(SOURCES, file), 'utf8'), file.endsWith('.tsx') ? 'tsx' : 'ts');

function readTree(): Tree {
  const routes = [...new Bun.Glob('**/*').scanSync({ cwd: join(SOURCES, 'app') })].map(
    (route): [string, string] => {
      const file = `app/${route}`;
      if (!route.endsWith('.tsx')) return [route, ''];
      const source = readFileSync(join(SOURCES, file), 'utf8');
      const imported = codeImportedFiles(file, source, SOURCES);
      // A redirect shows its destination's screen. Follow only the fallback's direct return to Heute.
      if (route === '+not-found.tsx' && /return <Redirect href="\/" \/>;\s*}\s*$/.test(source))
        imported.push('app/(app)/(heute)/index.tsx');
      return [
        route,
        [file, ...imported.filter((module) => existsSync(join(SOURCES, module)))].map(codeOf).join('\n'),
      ];
    },
  );
  const entries = readdirSync(FLOWS, { withFileTypes: true }).filter(({ name }) => !name.startsWith('.'));
  const files = entries.map((entry): [string, string] => [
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
  for (const [id, row] of Object.entries(tree.rows)) {
    for (const flow of row.flows)
      expect(problemsOf({ files: without(tree.files, flow) })).toContain(`${id}: e2e/flows/ has no ${flow}`);
    for (const [route, screen] of Object.entries(row.screens)) {
      expect(problemsOf({ routes: without(tree.routes, route) })).toContain(
        `${id}: src/app/ has no ${route}`,
      );
      expect(problemsOf({ routes: new Map([...tree.routes, [route, '']]) })).toContain(
        `${id}: ${route} or a module it imports must contain testID="${screen}" written out`,
      );
    }
  }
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

/** False while the map's type refuses a flow file Maestro would skip; the type check fails otherwise. */
const takesDisabled: 'x.yaml.disabled' extends FieldFlow['flows'][number] ? true : false = false;

test('what Maestro would run or skip outside the map fails: another file, a folder, a config', () => {
  expect(takesDisabled).toBe(false);
  for (const name of ['new.yaml', 'old.yml', 'config.yaml', 'folder'])
    expect(problemsOf({ files: new Map([...tree.files, [name, '']]) })).toEqual([
      `e2e/flows/${name} is in no row`,
    ]);
});

test('a screen no row names fails, and a layout is no screen', () => {
  for (const [route, problems] of [
    ['mehr/probe.tsx', ['src/app/mehr/probe.tsx is in no row']],
    ['probe/_layout.tsx', []],
    ['mehr/probe.ts', ['src/app/mehr/probe.ts must end in .tsx']],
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

// A phone's keyboard can drop letters. Unchecked, the run fails some steps later and names a step that is fine.
const TYPES_ADDRESS = /inputText: "?([^\s"]+@example\.com).*\n(?: *#.*\n)*(.*)/g;
const uncheckedAddresses = (source: string): string[] =>
  [...source.matchAll(TYPES_ADDRESS)].flatMap(([, address = '', next = '']) =>
    next.trim() === `- assertVisible: (?-i:${address})` ? [] : [address],
  );

const readFlows = (name: 'flows' | 'steps' | 'updates'): Map<string, string> => {
  const folder = join(repositoryRoot, 'apps/mobile/e2e', name);
  return new Map(readdirSync(folder).map((file) => [file, readFileSync(join(folder, file), 'utf8')]));
};

test('every address a flow types is checked before the next step', () => {
  const sources = [...readFlows('flows').values(), ...readFlows('steps').values()];
  expect(sources.flatMap(uncheckedAddresses)).toEqual([]);
  expect(sources.join('').match(TYPES_ADDRESS)?.length).toBeGreaterThan(1);
  for (const typed of ['a@example.com', '"a@example.com\\n"', 'a@example.com # typed'])
    expect(uncheckedAddresses(`- inputText: ${typed}\n- pressKey: Enter\n`)).toEqual(['a@example.com']);
});

// Maestro's Enter closes an Android keyboard. Letters typed while it opens again arrive in another order
// (steps/to-password.yaml).
const typesAfterEnter = (source: string): boolean =>
  source
    .split('- pressKey: Enter')
    .slice(1)
    .some((rest) => {
      const [before = '', ...typed] = rest.split('- inputText:');
      return typed.length > 0 && !before.includes('- tapOn:');
    });

const IPHONE_ONLY = /^( *)- runFlow:\n\1 +when:\n\1 +platform: iOS\n(?:\1 +.*\n)*/gm;
/** What Android runs, shared steps written out: Enter may stand in one file and the typing in another. */
const onAndroid = (source: string, steps: ReadonlyMap<string, string>): string =>
  source
    .replace(IPHONE_ONLY, '')
    .replace(/^.*\b(?:runFlow|file): (?:\.\.\/steps\/)?(\S+\.yaml)$/gm, (_line, name: string) =>
      onAndroid(steps.get(name) ?? '', steps),
    );

test('no flow types behind Enter without a tap in between', () => {
  const steps = readFlows('steps');
  const typing = (shared: ReadonlyMap<string, string>): string[] =>
    [...readFlows('flows')].flatMap(([name, source]) =>
      typesAfterEnter(onAndroid(source, shared)) ? [name] : [],
    );
  expect(typing(steps)).toEqual([]);
  const toPassword = steps.get('to-password.yaml') ?? '';
  for (const entering of [
    toPassword.replace(/tapOn: .*/, 'pressKey: Enter'),
    toPassword.replace(': Android', ': x').replace(': iOS', ': Android').replace(': x', ': iOS'),
  ])
    expect(typing(new Map(steps).set('to-password.yaml', entering))).toContain('sign-in.yaml');
  const enter = '- pressKey: Enter\n- runFlow: password-focused.yaml\n';
  expect(typesAfterEnter(`${enter}- inputText: a\n`)).toBe(true);
  expect(typesAfterEnter(`${enter}- tapOn: b\n- inputText: a\n`)).toBe(false);
});

// The merge queue runs Android alone, so a step only an iPhone fails would redden the nightly first. An iPhone
// reads a visit's card as one label, and asks whether to open the app's link only the first time.
const STAND_IN = readFileSync(join(repositoryRoot, 'apps/mobile/e2e/stand-in.ts'), 'utf8');
const VISITS = [...STAND_IN.matchAll(/\{ title: '([^']+)', hours/g)].flatMap(([, title]) => title ?? []);
const BARE_VISIT = new RegExp(
  `^[ -]*(?:assertVisible|visible|tapOn|element|text): "?(?:${VISITS.join('|')})"?$`,
  'm',
);
const ASKED_ONCE = /visible: Open\n *commands:\n *- tapOn: Open\n/g;
const failsOnIphone = (source: string): boolean =>
  BARE_VISIT.test(source) || /\b(?:visible|tapOn): Open\n/.test(source.replace(ASKED_ONCE, ''));

test('no flow names a visit by its bare title or expects an iPhone to ask before every link', () => {
  const steps = readFlows('steps');
  const sources = [...readFlows('flows'), ...steps];
  expect(sources.flatMap(([name, source]) => (failsOnIphone(source) ? [name] : []))).toEqual([]);
  expect(VISITS).toContain('Heizung warten');
  expect(failsOnIphone('- assertVisible: Heizung warten\n')).toBe(true);
  expect(failsOnIphone('- assertVisible: .*Heizung warten.*\n')).toBe(false);
  const openVisit = steps.get('open-visit.yaml') ?? '';
  expect(failsOnIphone(openVisit.replace('Open|Einsatz', 'Open'))).toBe(true);
  expect(failsOnIphone(openVisit.replace(ASKED_ONCE, '- tapOn: Open\n'))).toBe(true);
});

// A swipe takes a busy phone up to 7 seconds and a long page several of them, so Maestro's own 20 seconds can end
// a scroll whose target is still behind the bottom bar.
const patientScrollSchema = z.looseObject({ timeout: z.number().min(60_000) });
/** The scrolls of a parsed flow, those inside other commands included, that may end before a minute. */
const hurriedScrolls = (flow: unknown): unknown[] =>
  typeof flow !== 'object' || flow === null
    ? []
    : Object.entries(flow).flatMap(([name, value]: [string, unknown]) => {
        if (name !== 'scrollUntilVisible') return hurriedScrolls(value);
        return patientScrollSchema.safeParse(value).success ? [] : [value];
      });

test('every scroll gives a slow phone the minute the other waits give it', () => {
  const sources = (['flows', 'steps', 'updates'] as const)
    .flatMap((name) => [...readFlows(name)])
    .filter(([name]) => name.endsWith('.yaml'));
  expect(
    sources.flatMap(([name, source]) => hurriedScrolls(Bun.YAML.parse(source)).map(() => name)),
    'Add `timeout: 60000` to each scrollUntilVisible of these files.',
  ).toEqual([]);
  const scroll = { element: 'Mehr' };
  const nested = (command: object) => [{ appId: 'a' }, [{ runFlow: { commands: [command] } }]];
  expect(hurriedScrolls(nested({ scrollUntilVisible: { ...scroll, timeout: 60_000 } }))).toEqual([]);
  expect(hurriedScrolls(nested({ scrollUntilVisible: { ...scroll, timeout: 20_000 } }))).toHaveLength(1);
  expect(
    hurriedScrolls([{ scrollUntilVisible: scroll }, { extendedWaitUntil: { timeout: 60_000 } }]),
  ).toEqual([scroll]);
});

// A run may cross midnight in Berlin, and a visit's page then says „Stand gestern, 23:59“. Heute never does,
// because its day ends at midnight.
const AGE = /: "?((?:Offline · )?Stand [^"\n]*)/g;
const failsAfterMidnight = (source: string): boolean =>
  [...source.matchAll(AGE)].some(
    ([, age = '']) => !new RegExp(`^(?:${age})$`).test(age.replace(/Stand .*/, 'Stand gestern, 23:59')),
  );

test('no flow on the page of a visit fails because its run crosses midnight', () => {
  const sources = [...readFlows('flows'), ...readFlows('steps')].filter(([name]) => name !== 'heute.yaml');
  expect(sources.flatMap(([name, source]) => (failsAfterMidnight(source) ? [name] : []))).toEqual([]);
  expect(sources.flatMap(([, source]) => source.match(AGE) ?? []).length).toBeGreaterThan(1);
  expect(failsAfterMidnight('- assertVisible: Offline · Stand ..:..\n')).toBe(true);
  expect(failsAfterMidnight('- assertVisible: Stand ..:..\n')).toBe(true);
  expect(failsAfterMidnight('- assertVisible: Stand (gestern, )?..:..\n')).toBe(false);
});

// Without the pulls the flow still passes on a phone, and nothing else pulls Heute without signal.
test('Heute pulls once without signal and once after it is back', () => {
  const [, commands] = flowSchema.parse(Bun.YAML.parse(tree.files.get('heute.yaml') ?? ''));
  const notices = ['Gerade kein Netz', 'Offline · Stand ..:..'];
  const pulls = commands.filter(
    (step) =>
      typeof step !== 'string' &&
      ('swipe' in step || Object.values(step).some((text) => notices.some((notice) => notice === text))),
  );
  expect(pulls).toEqual([
    { swipe: expect.anything() },
    { assertVisible: 'Gerade kein Netz' },
    { assertVisible: 'Offline · Stand ..:..' },
    { swipe: expect.anything() },
    { assertNotVisible: 'Gerade kein Netz' },
    { assertNotVisible: 'Offline · Stand ..:..' },
  ]);
});

// "CI ran it on both platforms" needs no report: the parts cover the folder (flow-parts.test.ts), and
// its failure ends the job. These lines of run.ts carry that; a filter or a lost platform changes one.
const RUNS_EVERY_FLOW = [
  "await logged( name, MAESTRO, [ ...['--device', id, 'test', '--test-output-dir', results], ...['-e', `APP_ID=${applicationId}`], ...(checks ? [join(import.meta.dir, 'steps/keyboard-ready.yaml')] : []), ...files, ],",
  '} catch (error) { const xctest = new Map(',
  'const next = secondStart({ platform, start, keyboard: checks, output: says(),',
  "appCrashed: readdirSync(results, { encoding: 'utf8', recursive: true }).some( (file) => basename(file) === 'crash-report.txt', ), xctest, flows: files.map(",
  'if (next) { if (next.earlierFailure) process.exitCode = 1;',
  'console.warn(`::warning title=Maestro second start::${message}`);',
  "appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- ${message}\\n`); restartIos(id); return maestro('flows-second-start', next.files, 2);",
  'if (!checks || !KEYBOARD_FAILED.test(says())) throw error;',
  "const folder = join(import.meta.dir, 'flows');",
  "const [choice, ...extra] = rest.filter((argument) => argument !== '--no-build' && argument !== '--queue');",
  'const flow = part === undefined ? choice : undefined;',
  'const { flows, gestures, checkStore } = flow ? { flows: [resolve(flow)], gestures: [resolve(flow)], checkStore: false } : flowPlan(readdirSync(folder), part, queue);',
  'maestro( name, files.map((file) => resolve(folder, file)), );',
  "if (platform === 'ios') await runFlows('flows', flows); else {",
  "if (gestures.length) { await setButtonBar(id, 'gestures'); await runFlows('flows-gestures', gestures); }",
  "await setButtonBar(id, 'three-buttons'); await runFlows('flows-three-buttons', flows);",
  "if (checkStore) { const files = await (platform === 'android' ? androidStoredFiles : iosStoredFiles)(id, applicationId);",
  "const plain = storedFileProblems(files); if (plain.length) throw new Error(`The stored day is not proven encrypted: ${plain.join(', ')}.`);",
  "if (child.exitCode !== 0) { console.error(readFileSync(log, 'utf8').split('\\n').slice(-120).join('\\n')); throw new Error(",
];
const lostLines = (source: string): string[] =>
  RUNS_EVERY_FLOW.filter((line) => !source.replace(/\s+/g, ' ').includes(line));

test('both device jobs run every flow of the folder and fail with Maestro', () => {
  const run = readFileSync(join(repositoryRoot, 'apps/mobile/e2e/run.ts'), 'utf8');
  expect(
    lostLines(run),
    'A pinned line of run.ts changed. Check that both jobs still run the whole folder and fail with Maestro, then update the line here.',
  ).toEqual([]);
  expect(lostLines(run.replace("id, 'test',", "id, 'test', '--include-tags', 'E16-F01',"))).toHaveLength(1);
  expect(
    lostLines(run.replace("await runFlows('flows', flows)", "void runFlows('flows', flows)")),
  ).toHaveLength(1);
  expect(lostLines(run.replace("join(import.meta.dir, 'flows')", "'flows/shell.yaml'"))).toHaveLength(1);
  expect(lostLines(run.replace('const [choice, ', "const [choice = 'shell.yaml', "))).toHaveLength(1);
  expect(
    lostLines(run.replace('throw new Error(`${name} ended', 'return void (`${name} ended')),
  ).toHaveLength(1);
  expect(lostLines(run.replace('if (next.earlierFailure) process.exitCode = 1;', ''))).toHaveLength(1);
  expect(lostLines(run.replace('next.files, 2', 'next.files, 1'))).toHaveLength(1);
  expect(lostLines(run.replace('restartIos(id);', ''))).toHaveLength(1);
  // The proof that the stored day is encrypted runs behind the flows and fails the job too.
  expect(
    lostLines(run.replace('if (plain.length) throw new Error(', 'if (plain.length) console.warn(')),
  ).toHaveLength(1);
  expect(lostLines(run.replace('if (checkStore) {', 'if (!checkStore) {'))).toHaveLength(1);
  // Neither the nightly's workflow nor a landing's job names one flow.
  const nightly = readWorkflow('mobile.yml');
  expect(nightly.at('jobs', 'parts', 'steps', 2, 'run')).toBe(
    'bun apps/mobile/e2e/flow-parts.ts >> "$GITHUB_OUTPUT"',
  );
  for (const platform of ['android', 'ios']) {
    expect(nightly.at('jobs', platform, 'strategy')).toEqual({
      'fail-fast': false,
      matrix: { part: '${{ fromJSON(needs.parts.outputs.parts) }}' },
    });
    expect(nightly.step(platform, 'Build the app and run its flows')).toEqual({
      name: 'Build the app and run its flows',
      run: `bun apps/mobile/e2e/run.ts ${platform} --part=\${{ matrix.part }}`,
    });
    expect(String(nightly.step(platform, 'Keep the compiler caches').if)).toStartWith('matrix.part == 1 && ');
  }
  expect(readFileSync(join(repositoryRoot, 'scripts/ci/job.ts'), 'utf8')).toContain(
    "[process.execPath, ['apps/mobile/e2e/run.ts', 'android', `--part=${shard}`, '--queue']]",
  );
});
