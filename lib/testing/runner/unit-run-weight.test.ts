// Rule test: a unit run of many convention tests never runs outside a heavy slot, however it is started.
import { expect, test } from 'bun:test';
import { cpSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { temporaryDirectory } from '../temporary-directory';
import {
  BROAD_CONVENTION_FILES,
  BROAD_RUN_REFUSAL,
  HEAVY_SLOT_VARIABLE,
  isBroadUnitRun,
  mayRunBroadly,
  selectedUnitFiles,
  unitRunParts,
} from './unit-run-weight';

const ROOT = '/repo';
const conventions = Array.from(
  { length: BROAD_CONVENTION_FILES + 1 },
  (_, n) => `lib/conventions/rule-${n}.test.ts`,
);
const others = Array.from({ length: 200 }, (_, n) => `lib/time-tracking/entry-${n}.test.ts`);
const files = [...conventions, ...others, 'packages/domain/src/berlin.test.ts'];
const broad = (...args: string[]): boolean => isBroadUnitRun(selectedUnitFiles(args, files, ROOT));

test("the whole suite runs in two processes, each file once and in order, and a part's single file in one", () => {
  const suite = [
    './lib/a.test.ts',
    './lib/testing/a.test.ts',
    './lib/testing/b.test.ts',
    './lib/ui/a.test.ts',
  ];
  expect(unitRunParts(suite)).toEqual([
    ['./lib/a.test.ts', './lib/ui/a.test.ts'],
    ['./lib/testing/a.test.ts', './lib/testing/b.test.ts'],
  ]);
  // The CI mirror's host part names one file. An empty part would make Bun run the whole suite.
  expect(unitRunParts(['./lib/testing/a.test.ts'])).toEqual([['./lib/testing/a.test.ts']]);
});

test('the whole suite and the whole convention folder are broad, in every form Bun reads a path', () => {
  for (const args of [
    [],
    ['--timeout', '60000'],
    ['-t', 'time-tracking'],
    ['lib/conventions'],
    ['lib/conventions/'],
    ['./lib/conventions'],
    ['./lib/conventions/'],
    [`${ROOT}/lib/conventions`],
    ['./lib/conventions/.'],
    [ROOT],
    ['--max-concurrency', '1'],
    ['./lib'],
    ['.test.ts'],
    ['lib/field-sync', 'packages', 'lib/conventions'],
    conventions.map((file) => `./${file}`),
  ])
    expect(broad(...args), args.join(' ')).toBe(true);
});

test('a few named convention tests and any number of other tests run at once', () => {
  for (const args of [
    ['lib/time-tracking'],
    ['./lib/time-tracking', './packages'],
    ['lib/conventions/rule-1.test.ts', 'lib/time-tracking'],
    conventions.slice(1),
    ['./conventions'],
    ['lib/absent'],
  ])
    expect(broad(...args), args.join(' ')).toBe(false);
});

test('only CI and a heavy slot admit a broad run', () => {
  expect(mayRunBroadly({ CI: 'true' })).toBe(true);
  expect(mayRunBroadly({ [HEAVY_SLOT_VARIABLE]: '0' })).toBe(true);
  expect(mayRunBroadly({})).toBe(false);
  expect(mayRunBroadly({ CI: '', [HEAVY_SLOT_VARIABLE]: '' })).toBe(false);
});

/** A small repository with this one's Bun settings and unit preload, and empty convention tests. */
async function repositoryWithConventionTests(count: number): Promise<string> {
  const source = resolve(import.meta.dir, '../../..');
  const copy = temporaryDirectory('werkflow-unit-run-weight-');
  const preload = await Bun.build({
    entrypoints: [join(source, 'scripts/unit-test-preload.ts')],
    root: source,
    target: 'bun',
    packages: 'external',
    metafile: true,
  });
  const modules = Object.keys(preload.metafile?.inputs ?? {}).map((file) => relative(source, resolve(file)));
  for (const file of ['bunfig.toml', 'tsconfig.json', ...modules])
    cpSync(join(source, file), join(copy, file), { recursive: true });
  symlinkSync(join(source, 'node_modules'), join(copy, 'node_modules'));
  mkdirSync(join(copy, 'lib/conventions'), { recursive: true });
  for (let n = 0; n < count; n += 1)
    writeFileSync(
      join(copy, `lib/conventions/rule-${n}.test.ts`),
      "import { test } from 'bun:test';\ntest('empty', () => {});\n",
    );
  // The preload lists the repository's files through Git.
  const init = Bun.spawnSync(['git', 'init', '--quiet'], { cwd: copy });
  expect(init.exitCode, init.stderr.toString()).toBe(0);
  return copy;
}

// The run of 2026-12-23 came from a script file, which the shell guard does not read.
test('a bare bun test stops at the first convention test too many and names the runner', async () => {
  const run = (cwd: string, slot: string, flags: string[] = []) => {
    const { exitCode, stderr } = Bun.spawnSync([process.execPath, 'test', ...flags, 'lib/conventions/'], {
      cwd,
      env: { ...process.env, CI: '', [HEAVY_SLOT_VARIABLE]: slot },
      stdout: 'ignore',
      stderr: 'pipe',
    });
    return { exitCode, errors: stderr.toString() };
  };
  const small = await repositoryWithConventionTests(BROAD_CONVENTION_FILES);
  // A file that runs again is still one file.
  for (const flags of [[], ['--rerun-each=2']]) {
    const atTheLine = run(small, '', flags);
    expect(atTheLine.exitCode, atTheLine.errors).toBe(0);
  }
  const tooMany = await repositoryWithConventionTests(BROAD_CONVENTION_FILES + 1);
  const refused = run(tooMany, '');
  expect(refused.exitCode, refused.errors).toBe(1);
  expect(refused.errors).toContain(BROAD_RUN_REFUSAL);
  const inSlot = run(tooMany, '0');
  expect(inSlot.exitCode, inSlot.errors).toBe(0);
});
