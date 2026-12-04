import { beforeEach, mock, setDefaultTimeout } from 'bun:test';
import fc from 'fast-check';
import { openSync, writeSync } from 'node:fs';
import { PROPERTY_SEED_VARIABLE, propertyRunSettings } from '../lib/testing/property-runs';
import { UNIT_PROGRESS_ENVIRONMENT } from '../lib/testing/runner/unit-run-watchdog';
import { registerTemporaryDirectoryCleanup } from '../lib/testing/temporary-directory';
import { UNIT_TEST_TIMEOUT_MS } from './unit-test-timeout';

// bunfig.toml preloads this module into every `bun test` process. A unit test
// asserts no duration. Tests that read the whole source tree take two seconds
// on a quiet workstation and took up to thirteen right after a build, against
// Bun's default of five. Bun ignores a timeout in bunfig.toml, and in Bun
// 1.3.14 this call bounds only the first test file of a run, so
// scripts/run-unit-tests.ts also passes the same bound as `--timeout` for
// every file (a probe of three six-second tests failed two without it).
setDefaultTimeout(UNIT_TEST_TIMEOUT_MS);

// The 'server-only' package throws on load outside the React server build, so
// every unit test needs it replaced before a server module loads. Mocked here
// once, before any test file runs, a test cannot load a server module unmocked,
// whether it imports statically, alone or after another file. Bun reads
// bunfig.toml from the working directory only: `bun run test:unit <path>` runs
// from the repository root wherever it starts, a bare `bun test` in a
// subfolder gets no preload. A fixture that runs as a plain `bun <file>`
// process gets none either and mocks it itself.
mock.module('server-only', () => ({}));

// Every property test draws from one seed and run count (lib/testing/property-runs.ts). A random
// seed is printed up front, so a failure that fast-check reports by seed can be replayed.
const propertyRuns = propertyRunSettings(process.env, () => Math.floor(Math.random() * 2 ** 31));
fc.configureGlobal(propertyRuns);
if (process.env[PROPERTY_SEED_VARIABLE] === 'random') {
  console.info(`[properties] seed ${propertyRuns.seed}, ${propertyRuns.numRuns} runs per property`);
  console.info(
    `[properties] Replay: WERKFLOW_PROPERTY_RUNS=${propertyRuns.numRuns} WERKFLOW_PROPERTY_SEED=${propertyRuns.seed} bun run test:properties`,
  );
}

// Under the runner, each test appends its file to the runner's progress file
// before it starts. The write is synchronous, so it lands even when the test
// then blocks the event loop. The variable is removed so a process a test
// starts does not report into the runner's file.
const progressFile = process.env[UNIT_PROGRESS_ENVIRONMENT];
delete process.env[UNIT_PROGRESS_ENVIRONMENT];
if (progressFile) {
  const progress = openSync(progressFile, 'a');
  beforeEach(() => {
    writeSync(progress, `${Bun.main}\n`);
  });
}

// Removes each folder a test made with temporaryDirectory: one made during a
// test after it, one made outside a test when the run ends.
registerTemporaryDirectoryCleanup();
