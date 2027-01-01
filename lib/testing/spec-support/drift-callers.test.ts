// Rule test: the specs that hold a screen to its design fail on drift in every run but one. Only the company
// captures of the screen a comparison names record it, and nothing but that run's own command says so.
// check:changed scans tests/audit/visual/{acceptance-company,drift-admin,drift-team}.spec.ts tests/audit/support/drift/check.ts
import { afterAll, expect, mock, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { importLoadingSaxon } from '../../invoicing/fixtures/saxon-import';
import { comparisonGrep } from '../drift/compare-run';
import { screenComparisonCommand } from '../runner/screen-comparison-run';
import { browserRunPaths } from '../runs/run-paths';
import type { RunManifest } from '../../../tests/golden/support/run-state';

const repositoryRoot = join(import.meta.dir, '../../..');
type View = { width: number; scheme: 'light' };
type Body = (fixtures: object, testInfo: object) => Promise<void>;

/** A page with one drift: its main region has no page part. Each measure runs in the page by its name. */
const answers: Record<string, unknown> = {
  markScope: true,
  outermost: [],
  closeScan: [],
  listSizes: [],
  filledPrimaryActions: [],
  markTexts: { found: true, marked: [], problems: [], loaded: {} },
};
const devtools = { send: () => Promise.resolve({ root: {}, nodeIds: [] }), detach: () => Promise.resolve() };
const page = {
  evaluate: (measure: { name: string }) => Promise.resolve(measure.name ? answers[measure.name] : 2),
  context: () => ({ newCDPSession: () => Promise.resolve(devtools) }),
};

const bodies = new Map<string, Body>();
const register = Object.assign((title: string, body: Body) => bodies.set(title, body), {
  describe: (_title: string, group: () => void) => group(),
  use: () => {},
  afterEach: () => {},
});
const views: View[] = [];
await importLoadingSaxon(async () => {
  const support = '../../../tests/audit/support';
  mock.module(`${support}/fixtures`, () => ({ test: register, expect }));
  mock.module(`${support}/drift/registry`, () => ({
    grundlagenReference: () => ({ markup: '', glyphs: [] }),
    placeGrundlagenProbes: () => Promise.resolve(),
  }));
  mock.module(`${support}/acceptance-captures`, () => ({
    settleAcceptanceEntries: () => {},
    writeCapture: () => Promise.resolve(),
  }));
  mock.module(`${support}/company/views`, () => ({
    inEachCompanyView: async (
      _opener: object,
      _screen: object,
      look: (view: object) => Promise<void>,
      widths: readonly number[] = [1280, 375],
    ) => {
      for (const width of widths) {
        views.push({ width, scheme: 'light' });
        await look({ page, scope: page, width, scheme: 'light' });
      }
    },
  }));
  await import('../../../tests/audit/visual/acceptance-company.spec');
  await import('../../../tests/audit/visual/drift-admin.spec');
  await import('../../../tests/audit/visual/drift-team.spec');
});

const runKey = `drift-callers-${process.pid}`;
const { directory } = browserRunPaths(repositoryRoot, runKey);
// An iteration's environment, with a variable an .env.local can bring into any run; it must turn nothing off.
const variables = {
  WERKFLOW_RUN_KEY: runKey,
  WERKFLOW_TEST_LANE: 'iteration',
  WERKFLOW_TEST_SUITE: 'audit',
  WERKFLOW_COMPARED_SCREEN: 'admin-kunden',
};
const before = Object.keys(variables).map((name) => [name, process.env[name]] as const);
Object.assign(process.env, variables);
afterAll(() => {
  for (const [name, value] of before)
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  rmSync(directory, { recursive: true, force: true });
});

/** What the runner records of a run; the specs read its lane, suite and command. */
const recorded: RunManifest = {
  version: 1,
  runKey,
  sourceRunKey: null,
  lane: 'iteration',
  suite: 'audit',
  // The comparison's own selection, which says nothing about the run.
  grep: comparisonGrep(['admin-kunden', 'buero-kunden']),
  command: 'bun x playwright test',
  status: 'running',
  startedAt: '2026-12-31T00:00:00.000Z',
  completedAt: null,
  gitHead: '',
  sourceFingerprint: '',
  buildId: null,
  baseUrl: '',
  projectRef: '',
  r2Bucket: '',
  total: 1,
  passed: 0,
  failed: 0,
  skipped: 0,
  failures: [],
  world: null,
  retainedAt: null,
  cleanedAt: null,
  classification: null,
  classifiedAt: null,
  rootCause: null,
  prevention: null,
  rerunOverrideReason: null,
};

/** Runs one test of a spec in a run the runner started with this command, and answers what it did with the drift. */
async function drift(
  title: string,
  run: Partial<RunManifest>,
): Promise<{ failed: boolean; widths: number[] }> {
  views.length = 0;
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, 'manifest.json'), JSON.stringify({ ...recorded, ...run }));
  const body = bodies.get(title);
  if (!body) throw new Error(`No spec has the test ${title}.`);
  const failed = await body({}, { attach: () => Promise.resolve() }).then(
    () => false,
    (error: unknown) => {
      expect(String(error)).toContain('part as its root');
      return true;
    },
  );
  return { failed, widths: views.map(({ width }) => width) };
}

const compared = { command: screenComparisonCommand('admin-kunden') };
const capture = '@ACCEPT shk-betrieb admin-kunden';

test('every ordinary run fails on the drift of a capture', async () => {
  const others = [{}, { ...compared, lane: 'group' }, { ...compared, lane: 'diagnostic' }] as const;
  for (const run of others) expect((await drift(capture, run)).failed).toBe(true);
});

test('a comparison records its own captures with their parts, and fails on every other one', async () => {
  expect(await drift(capture, compared)).toEqual({ failed: false, widths: [1920, 1280, 375] });
  const evidence = join(directory, 'drift/admin-kunden-1280-light.json');
  expect(existsSync(evidence) && JSON.parse(readFileSync(evidence, 'utf8'))).toMatchObject({
    roots: [],
    parts: [],
  });
  expect((await drift('@ACCEPT shk-betrieb buero-kunden', compared)).failed).toBe(false);
  expect((await drift('@ACCEPT shk-betrieb admin-aufgaben', compared)).failed).toBe(true);
});

test('the converted screens fail on drift in every run, a comparison of their own screen included', async () => {
  for (const run of [compared, {}])
    for (const screen of ['admin-kunden', 'buero-aufgaben'])
      expect((await drift(`${screen} has no drift`, run)).failed).toBe(true);
});
