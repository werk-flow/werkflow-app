// Rule test: each unit file must leave the globals it replaces as it found them.
import { expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { temporaryDirectory } from '../temporary-directory';

// The subprocess loads `scripts/unit-test-preload.ts` through `bunfig.toml`.
const repositoryRoot = resolve(import.meta.dir, '../../..');

// Under an AI agent (CLAUDECODE, REPL_ID or AGENT set), Bun leaves out the `(pass)` lines these
// tests read, so the probe runs without those variables.
const agentVariables = new Set(['CLAUDECODE', 'REPL_ID', 'AGENT']);
const probeEnvironment = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !agentVariables.has(name)),
);

async function runGlobalProbes(...probes: string[]): Promise<{ code: number; output: string }> {
  const child = Bun.spawn([process.execPath, 'scripts/run-unit-tests.ts', ...probes], {
    cwd: repositoryRoot,
    env: probeEnvironment,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [code, output] = await Promise.all([child.exited, new Response(child.stderr).text()]);
  return { code, output };
}

test('the unit runner names the leaking file and properties after its teardown', async () => {
  const folder = temporaryDirectory('unit-global-probe-');
  const restoring = join(folder, 'restoring.test.ts');
  const leaking = join(folder, 'leaking.test.ts');
  writeFileSync(
    restoring,
    `
import { afterAll, expect, test } from 'bun:test';
const original = globalThis.fetch;
const replacement = () => Promise.resolve(new Response('scoped'));
globalThis.fetch = replacement;
afterAll(() => { globalThis.fetch = original; });
test('runs with the replacement', () => {
  expect(typeof original.preconnect).toBe('function');
  expect(globalThis.fetch).toBe(replacement);
});
`,
  );
  writeFileSync(
    leaking,
    `
import { afterAll, expect, test } from 'bun:test';
const replacement = () => Promise.resolve(new Response('leaked'));
globalThis.fetch = replacement;
afterAll(() => { Object.defineProperty(navigator, 'onLine', { value: true, configurable: true }); });
test('runs with the leaked replacement', () => expect(globalThis.fetch).toBe(replacement));
`,
  );

  const passed = await runGlobalProbes(restoring);
  expect(passed.code, passed.output).toBe(0);
  expect(passed.output).toContain('(pass) runs with the replacement');

  const failed = await runGlobalProbes(leaking, restoring);
  expect(failed.code, failed.output).toBe(1);
  expect(failed.output).toContain(
    `[unit-globals] ${leaking} left changed properties: globalThis.fetch, globalThis.navigator.onLine`,
  );
  expect(failed.output).toContain('(pass) runs with the replacement');
  expect(failed.output).not.toContain(`[unit-globals] ${restoring}`);

  const last = await runGlobalProbes(leaking);
  expect(last.code, last.output).toBe(1);
  expect(last.output).toContain(`[unit-globals] ${leaking} left changed properties:`);
});

test('an unrestorable global stops the runner before the next file loads', async () => {
  const folder = temporaryDirectory('unit-global-unrestorable-probe-');
  const leaking = join(folder, 'unrestorable.test.ts');
  const following = join(folder, 'following.test.ts');
  writeFileSync(
    leaking,
    `
import { test } from 'bun:test';
test('leaves a non-configurable locks property', () => {
  Object.defineProperty(navigator, 'locks', { configurable: false, value: {} });
});
`,
  );
  writeFileSync(following, "throw new Error('The next file loaded');\n");

  const { code, output } = await runGlobalProbes(leaking, following);
  expect(code, output).toBe(1);
  expect(output).toContain(
    `[unit-globals] ${leaking} left changed properties: globalThis.navigator.locks (could not restore)`,
  );
  expect(output).not.toContain('The next file loaded');
});
