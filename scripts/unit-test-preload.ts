import { afterAll, beforeEach, mock, setDefaultTimeout } from 'bun:test';
import fc from 'fast-check';
import { openSync, readFileSync, writeSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { PROPERTY_SEED_VARIABLE, propertyRunSettings } from '../lib/testing/property-runs';
import { registerRepositoryListingGuard } from '../lib/testing/runner/repository-listing-guard';
import { UNIT_PROGRESS_ENVIRONMENT } from '../lib/testing/runner/unit-run-watchdog';
import {
  BROAD_CONVENTION_FILES,
  BROAD_RUN_REFUSAL,
  isConventionTest,
  mayRunBroadly,
} from '../lib/testing/runner/unit-run-weight';
import { registerTemporaryDirectoryCleanup } from '../lib/testing/temporary-directory';
import { restoreTestProperty } from '../lib/testing/test-properties';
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

const guardedGlobals: readonly PropertyKey[] = [
  'fetch',
  'Date',
  'setTimeout',
  'setInterval',
  'clearTimeout',
  'clearInterval',
  'crypto',
  'navigator',
  'indexedDB',
  'localStorage',
  'sessionStorage',
  'Response',
  'Request',
  'window',
  'document',
  'Function',
  'IDBCursor',
  'IDBCursorWithValue',
  'IDBDatabase',
  'IDBFactory',
  'IDBIndex',
  'IDBKeyRange',
  'IDBObjectStore',
  'IDBOpenDBRequest',
  'IDBRecord',
  'IDBRequest',
  'IDBTransaction',
  'IDBVersionChangeEvent',
  Symbol.for('@vercel/rusty-runtime-ipc'),
];

function snapshotGlobalProperties(target: object, keys: readonly PropertyKey[], prefix = 'globalThis.') {
  return keys.map((key) => ({
    target,
    key,
    name: `${prefix}${String(key)}`,
    descriptor: Object.getOwnPropertyDescriptor(target, key),
  }));
}

function sameDescriptor(
  first: PropertyDescriptor | undefined,
  second: PropertyDescriptor | undefined,
): boolean {
  if (!first || !second) return first === second;
  return (
    first.configurable === second.configurable &&
    first.enumerable === second.enumerable &&
    first.writable === second.writable &&
    first.get === second.get &&
    first.set === second.set &&
    Object.is(first.value, second.value)
  );
}

const repositoryRoot = resolve(import.meta.dir, '..');
// Read before any test file can change the environment.
const runsBroadly = mayRunBroadly(process.env);
const conventionTests = new Set<string>();

/**
 * Stops a run that no heavy slot admitted at its first convention test too many. The runner takes the
 * slot itself; this reaches a bare `bun test`, also one a script starts, which no shell guard reads.
 * It does not reach `--isolate` and `--parallel`, which load this file afresh for each test file, or a run
 * started in a subfolder, where Bun reads no bunfig.toml and so no preload.
 */
function refuseBroadRun(testFile: string): void {
  if (runsBroadly || !isConventionTest(relative(repositoryRoot, testFile))) return;
  conventionTests.add(testFile);
  if (conventionTests.size <= BROAD_CONVENTION_FILES) return;
  writeSync(process.stderr.fd, `${BROAD_RUN_REFUSAL}\n`);
  process.exit(1);
}

function registerUnitGlobalGuard(): void {
  // A test file that lists repository paths its globs do not declare fails with the leaking ones
  // (lib/testing/runner/repository-listing-guard.ts).
  const listingFailures = registerRepositoryListingGuard(repositoryRoot, mock.module);
  // Every file starts from this baseline. Restore a leak before the next file can read it.
  const originals = [
    ...snapshotGlobalProperties(globalThis, guardedGlobals),
    ...snapshotGlobalProperties(navigator, ['onLine', 'locks'], 'globalThis.navigator.'),
  ];
  let previousFile: string | undefined;
  const failures: string[] = [];
  function checkPreviousFile(): boolean {
    if (previousFile === undefined) return true;
    failures.push(...listingFailures(previousFile));
    const leaked: string[] = [];
    let restoredAll = true;
    for (const { target, key, name, descriptor } of originals) {
      if (sameDescriptor(descriptor, Object.getOwnPropertyDescriptor(target, key))) continue;
      const restored = restoreTestProperty(target, key, descriptor);
      restoredAll &&= restored;
      leaked.push(restored ? name : `${name} (could not restore)`);
    }
    if (leaked.length)
      failures.push(`[unit-globals] ${previousFile} left changed properties: ${leaked.join(', ')}`);
    return restoredAll;
  }

  Bun.plugin({
    name: 'unit-global-guard',
    setup(build) {
      // The next entry loads after the preceding file's hooks, even when its import or teardown
      // threw. Restore the preceding file's globals before the new file or its imports can see them.
      build.onLoad({ filter: /\.test\.(?:ts|tsx|mjs)$/ }, ({ path }) => {
        if (path === Bun.main) {
          refuseBroadRun(path);
          if (!checkPreviousFile()) {
            writeSync(process.stderr.fd, `${failures.join('\n')}\n`);
            process.exit(1);
          }
          previousFile = path;
        }
        const loader = path.endsWith('.tsx') ? 'tsx' : path.endsWith('.mjs') ? 'js' : 'ts';
        return { loader, contents: readFileSync(path, 'utf8') };
      });
    },
  });
  // Unlike file hooks, the preload hook runs once, after the last file.
  afterAll(() => {
    checkPreviousFile();
    if (failures.length) throw new Error(failures.join('\n'));
  });
}

registerUnitGlobalGuard();
