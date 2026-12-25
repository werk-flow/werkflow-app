import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { withRunTemporaryFolder } from '../lib/testing/runner/run-temporary-folder';
import { partOf, partUnitFiles } from '../lib/testing/ci/dag';
import { acquireHeavySlot } from '../lib/testing/runner/heavy-slot';
import { runWatchedUnitTests } from '../lib/testing/runner/unit-run-watchdog';
import { isBroadUnitRun, selectedUnitFiles, unitRunParts } from '../lib/testing/runner/unit-run-weight';
import { withWorkspaceTestLock } from '../lib/testing/runner/workspace-test-lock';
import { UNIT_PROGRESS_DEADLINE_MS, UNIT_RUN_DEADLINE_MS, UNIT_TEST_TIMEOUT_MS } from './unit-test-timeout';

// The hang guard: the preload (bunfig.toml) bounds a bare `bun test`, and the
// flag bounds every file, which the preload alone does not (see the preload).
// Both fire inside the test process, so synchronous work outlives them; the
// watchdog (lib/testing/runner/unit-run-watchdog.ts) bounds the run from here.
//
// A process runs many files, and a `mock.module` stays registered for the
// files after it, so the order of the files is part of the result. Bun takes
// directory order from the file system, which differs between ext4, APFS and
// NTFS; the whole suite therefore runs in the same two processes, each in
// sorted order, on every machine (unitRunParts): at once in CI and on a Boat machine, in
// turn on a workstation, which other runs share.
//
// The run gets its own TMPDIR and fails when it leaves anything there
// (lib/testing/runner/run-temporary-folder.ts).
//
// A run of many convention tests, the whole suite included, waits for one of the machine's heavy slots
// and holds it until it exits (lib/testing/runner/unit-run-weight.ts).
const repositoryRoot = resolve(import.meta.dir, '..');
// On the CI mirror Fast's two parts each run their own files (CI_PART, lib/testing/ci/dag.ts).
// The workspace packages' unit tests sit under packages/, the phone app's beside its modules under apps/mobile/src.
const testFilesUnder = (folder: string): string[] =>
  readdirSync(resolve(repositoryRoot, folder), { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.test\.(?:ts|tsx|mjs)$/.test(name))
    .map((name) => `./${folder}/${name}`);
const testFiles = ['lib', 'packages', 'apps/mobile/src'].flatMap(testFilesUnder).sort();
const sortedTestFiles = (): string[] => partUnitFiles(testFiles, partOf(process.env.CI_PART, 'fast'));
const argumentsToRun = process.argv.slice(2);
const selected = selectedUnitFiles(
  argumentsToRun,
  testFiles.map((file) => file.slice('./'.length)),
  repositoryRoot,
);
if (isBroadUnitRun(selected)) (await acquireHeavySlot('test:unit'))?.enterUnitPhase();
await withWorkspaceTestLock({ operation: 'unit suite' }, async () => {
  const runStartedAt = Date.now();
  const { exitCode, leftovers } = await withRunTemporaryFolder(async () => {
    const runTests = async (testArguments: readonly string[]): Promise<number> => {
      const { exitCode: testExit, stopped } = await runWatchedUnitTests(
        ['--timeout', String(UNIT_TEST_TIMEOUT_MS), ...testArguments],
        { runMs: UNIT_RUN_DEADLINE_MS, progressMs: UNIT_PROGRESS_DEADLINE_MS },
        repositoryRoot,
        runStartedAt,
      );
      if (stopped !== null) console.error(`[unit-watchdog] Stopped: ${stopped}`);
      return testExit;
    };
    if (argumentsToRun.length) return runTests(argumentsToRun);
    const parts = unitRunParts(sortedTestFiles());
    if (!parts.length) throw new Error('The unit suite holds no test file.');
    const exits: number[] = [];
    const ownMachine = process.env.CI === 'true' || process.env.WERKFLOW_BOAT_MACHINE === '1';
    if (ownMachine) exits.push(...(await Promise.all(parts.map(runTests))));
    else for (const part of parts) exits.push(await runTests(part));
    return exits.find((code) => code !== 0) ?? 0;
  });
  if (leftovers.length)
    console.error(
      `[unit-tmp] The run left these in its TMPDIR: ${leftovers.join(', ')}. Make test folders with temporaryDirectory (lib/testing/temporary-directory.ts); code under test removes its own in finally.`,
    );
  process.exitCode = exitCode;
});
