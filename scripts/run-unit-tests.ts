import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { withRunTemporaryFolder } from '../lib/testing/runner/run-temporary-folder';
import { partOf, partUnitFiles } from '../lib/testing/ci/dag';
import { runWatchedUnitTests } from '../lib/testing/runner/unit-run-watchdog';
import { withWorkspaceTestLock } from '../lib/testing/runner/workspace-test-lock';
import { UNIT_PROGRESS_DEADLINE_MS, UNIT_RUN_DEADLINE_MS, UNIT_TEST_TIMEOUT_MS } from './unit-test-timeout';

// The hang guard: the preload (bunfig.toml) bounds a bare `bun test`, and the
// flag bounds every file, which the preload alone does not (see the preload).
// Both fire inside the test process, so synchronous work outlives them; the
// watchdog (lib/testing/runner/unit-run-watchdog.ts) bounds the run from here.
//
// One process runs every file, and a `mock.module` stays registered for the
// files after it, so the order of the files is part of the result. Bun takes
// directory order from the file system, which differs between ext4, APFS and
// NTFS; the whole suite therefore runs in one sorted order on every machine.
//
// The run gets its own TMPDIR and fails when it leaves anything there
// (lib/testing/runner/run-temporary-folder.ts).
const repositoryRoot = resolve(import.meta.dir, '..');
// On the CI mirror Fast's two parts each run their own files (CI_PART, lib/testing/ci/dag.ts).
// The workspace packages' unit tests sit under packages/, the phone app's beside its modules under apps/mobile/src.
const testFilesUnder = (folder: string): string[] =>
  readdirSync(resolve(repositoryRoot, folder), { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.test\.(?:ts|tsx|mjs)$/.test(name))
    .map((name) => `./${folder}/${name}`);
const sortedTestFiles = (): string[] =>
  partUnitFiles(
    ['lib', 'packages', 'apps/mobile/src'].flatMap(testFilesUnder).sort(),
    partOf(process.env.CI_PART, 'fast'),
  );
await withWorkspaceTestLock({ operation: 'unit suite' }, async () => {
  const argumentsToRun = process.argv.slice(2);
  const { exitCode, leftovers } = await withRunTemporaryFolder(async () => {
    const { exitCode: testExit, stopped } = await runWatchedUnitTests(
      [
        '--timeout',
        String(UNIT_TEST_TIMEOUT_MS),
        ...(argumentsToRun.length ? argumentsToRun : sortedTestFiles()),
      ],
      { runMs: UNIT_RUN_DEADLINE_MS, progressMs: UNIT_PROGRESS_DEADLINE_MS },
      repositoryRoot,
    );
    if (stopped !== null) console.error(`[unit-watchdog] Stopped: ${stopped}`);
    return testExit;
  });
  if (leftovers.length)
    console.error(
      `[unit-tmp] The run left these in its TMPDIR: ${leftovers.join(', ')}. Make test folders with temporaryDirectory (lib/testing/temporary-directory.ts); code under test removes its own in finally.`,
    );
  process.exitCode = exitCode;
});
