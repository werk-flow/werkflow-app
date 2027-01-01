import { expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createUnitRunWatchdog, runWatchedUnitTests } from './unit-run-watchdog';
import { temporaryDirectory } from '../temporary-directory';

// The runner's wall-clock bound must hold where Bun's own timeout cannot: a
// test that blocks its event loop. The first probe uses a fake clock, the second
// drives a real `bun test` of a planted blocking test.

test('a run without any progress is stopped and says no test started', () => {
  const watchdog = createUnitRunWatchdog({ runMs: 10_000, progressMs: 3_000 }, 0, resolve('/repository'));
  expect(watchdog.overdue(3_000)).toBeNull();
  expect(watchdog.overdue(3_001)).toBe(
    'no test started for 3 s; the run hangs before any test started (a test file failed to load or blocked at import).',
  );
});

// Bun's own timeout cannot fire while the planted loop holds the event loop, so
// without the kill this probe outlives its own 60 s bound and fails.
test('a test that blocks its event loop is stopped by the watchdog, which names its file', async () => {
  const repositoryRoot = resolve(import.meta.dir, '../../..');
  const folder = temporaryDirectory('unit-watchdog-');
  const blocking = join(folder, 'blocking.test.ts');
  writeFileSync(
    blocking,
    "import { test } from 'bun:test';\ntest('blocks', () => { const end = Date.now() + 90_000; while (Date.now() < end) {} });\n",
  );
  const result = await runWatchedUnitTests([blocking], { runMs: 30_000, progressMs: 2_000 }, repositoryRoot);
  expect(result.exitCode, result.stopped ?? 'not stopped').toBe(1);
  expect(result.stopped).toMatch(/^no test started for 2 s; the run hangs in .*blocking\.test\.ts /);
});
