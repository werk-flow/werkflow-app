import { expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { withTestSession } from '../local-stack/test-session';
import { staticGates } from '../selection/test-groups';
import { temporaryDirectory } from '../temporary-directory';
import { changedCheckSteps } from './changed-check-run';
import { withWorkspaceTestLock } from './workspace-test-lock';

const runnerPath = new URL('./changed-check-run.ts', import.meta.url).pathname;
const lockPath = new URL('./workspace-test-lock.ts', import.meta.url).pathname;
const sessionPath = new URL('../local-stack/test-session.ts', import.meta.url).pathname;

async function launchChangedCheck(repositoryRoot: string, program: string) {
  const child = Bun.spawn(
    [
      process.execPath,
      '-e',
      `
      import { changedCheckSteps, runChangedCheck } from ${JSON.stringify(runnerPath)};
      const repositoryRoot = process.cwd();
      ${program}
    `,
    ],
    { cwd: repositoryRoot, env: { ...process.env, CI: 'true' }, stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return { code, output: stdout + stderr };
}

test('dispatch uses every Fast gate script with only the changed paths for format and lint', () => {
  const formatted = ['package.json', 'components/view.tsx'];
  const linted = ['components/view.tsx'];
  const steps = changedCheckSteps({ formatted, linted, unitTests: [] }, 'bun');
  const gates = staticGates();
  expect(steps.filter(({ name }) => name.startsWith('static:')).map(({ name }) => name)).toEqual(
    gates.map(({ id }) => id),
  );
  for (const { id, script } of gates) {
    const command = ['bun', 'run', script];
    if (id === 'static:format') command.push('./package.json', './components/view.tsx');
    if (id === 'static:lint') command.push('--no-warn-ignored', './components/view.tsx');
    expect(steps.find(({ name }) => name === id)?.command).toEqual(command);
  }
  const empty = changedCheckSteps({ formatted: [], linted: [], unitTests: [] });
  expect(empty.map(({ name }) => name)).not.toContain('static:format');
  expect(empty.map(({ name }) => name)).not.toContain('static:lint');
});

test('a unit selection too large for this machine runs the whole suite through test:verify, which sends it to Boat', () => {
  const unitTests = (count: number) => Array.from({ length: count }, (_, index) => `./lib/t${index}.test.ts`);
  const unitStep = (count: number) =>
    changedCheckSteps({ formatted: [], linted: [], unitTests: unitTests(count) }, 'bun').find(({ name }) =>
      name.startsWith('unit'),
    );
  expect(unitStep(300)?.command).toEqual(['bun', 'scripts/run-unit-tests.ts', ...unitTests(300)]);
  expect(unitStep(301)).toEqual({
    name: 'unit:all',
    command: ['bun', 'run', 'test:verify', '--group', 'unit:all'],
  });
  expect(unitStep(0)).toBeUndefined();
});

test('a failed unused-code gate fails check:changed', async () => {
  const repositoryRoot = temporaryDirectory('changed-check-unused-');
  writeFileSync(
    join(repositoryRoot, 'package.json'),
    JSON.stringify({
      scripts: { 'unused:check': 'bun -e "process.exit(7)"' },
    }),
  );
  const result = await launchChangedCheck(
    repositoryRoot,
    `
    const steps = changedCheckSteps({ formatted: [], linted: [], unitTests: [] });
    process.exitCode = await runChangedCheck(steps.filter(({ name }) => name === 'static:unused'), repositoryRoot);
  `,
  );
  expect(result.code, result.output).toBe(1);
  expect(result.output).toContain('FAIL static:unused');
});

test('a spawn error keeps the workspace locked until sibling commands finish', async () => {
  const repositoryRoot = temporaryDirectory('changed-check-spawn-');
  const sibling = `
    import { assertWorkspaceTestLock } from ${JSON.stringify(lockPath)};
    assertWorkspaceTestLock(process.cwd());
    console.log('sibling held the lock');
  `;
  const result = await launchChangedCheck(
    repositoryRoot,
    `
    process.exitCode = await runChangedCheck([
      { name: 'missing', command: ['./missing-command'] },
      { name: 'sibling', command: [process.execPath, '-e', ${JSON.stringify(sibling)}] },
    ], repositoryRoot);
  `,
  );
  expect(result.code, result.output).toBe(1);
  expect(result.output).toContain('FAIL missing');
  expect(result.output).toContain('pass sibling');
  await withWorkspaceTestLock({ operation: 'after spawn error', repositoryRoot }, async () => {});
});

test('Ctrl-C in check:changed lets the verification step delete its Boat machine', async () => {
  const root = temporaryDirectory('changed-check-boat-');
  // Keep the package script's process group, but run only a stand-in with a fake Boat client.
  writeFileSync(join(root, 'fake-bun'), '#!/bin/sh\nexport CHECK_PID=$PPID\nexec bun run cleanup\n', {
    mode: 0o755,
  });
  writeFileSync(join(root, 'package.json'), JSON.stringify({ scripts: { cleanup: 'bun cleanup.ts' } }));
  writeFileSync(
    join(root, 'cleanup.ts'),
    `
    import { appendFileSync } from 'node:fs';
    import { withBoatKey } from ${JSON.stringify(join(import.meta.dir, '../boat/boat-key.ts'))};
    import { withMachine } from ${JSON.stringify(join(import.meta.dir, '../boat/run-machine.ts'))};
    const client = {
      usage: async () => undefined,
      delete: async (id) => appendFileSync('events', ' DELETE ' + id),
      sandbox: async () => { throw new Error('gone'); },
    };
    await withBoatKey(undefined, () => ({ kind: 'usable', key: 'test' }), (_, signal) =>
      withMachine({ client, id: 'bx_test', log: () => {} }, signal, async () => {
        const stopped = new Promise(resolve => signal.addEventListener('abort', resolve));
        appendFileSync('events', 'ready');
        process.kill(Number(process.env.CHECK_PID), 'SIGINT');
        await stopped;
      }));
  `,
  );
  const result = await launchChangedCheck(
    root,
    `
    const steps = changedCheckSteps({ formatted: [], linted: [], unitTests: Array(301) }, './fake-bun');
    await runChangedCheck(steps.filter(step => step.name === 'unit:all'), repositoryRoot);
  `,
  );
  expect(result.code, result.output).not.toBe(0);
  expect(result.output).toContain('The test session was cancelled.');
  expect(readFileSync(join(root, 'events'), 'utf8')).toBe('ready DELETE bx_test');
});

test('SIGTERM drains nested commands and releases the workspace lock', async () => {
  const repositoryRoot = temporaryDirectory('changed-check-cancel-');
  const result = await launchChangedCheck(
    repositoryRoot,
    `
    const inner = 'require("node:fs").writeFileSync("started", String(process.pid));' +
      ' process.kill(' + process.pid + ', "SIGTERM"); setInterval(() => {}, 1000);';
    const outer = 'import { runSessionCommand } from ' + ${JSON.stringify(JSON.stringify(sessionPath))} +
      '; await runSessionCommand([process.execPath, "-e", ' + JSON.stringify(inner) +
      '], { signal: new AbortController().signal, processGroup: "inherit-if-contained" });';
    try {
      process.exitCode = await runChangedCheck([
        { name: 'nested', command: [process.execPath, '-e', outer] },
      ], repositoryRoot);
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
  `,
  );
  expect(result.code, result.output).toBe(1);
  expect(result.output).toContain('The test session was cancelled.');
  const pid = Number(readFileSync(join(repositoryRoot, 'started'), 'utf8'));
  expect(() => process.kill(pid, 0)).toThrow();
  await withWorkspaceTestLock({ operation: 'after cancellation', repositoryRoot }, async () => {});
});

test('a second SIGTERM during cancellation still releases the workspace lock', async () => {
  const repositoryRoot = temporaryDirectory('changed-check-repeat-signal-');
  await expect(
    withTestSession((signal) =>
      withWorkspaceTestLock({ operation: 'cancel during the lock', repositoryRoot }, async () => {
        process.emit('SIGTERM', 'SIGTERM');
        expect(signal.aborted).toBe(true);
        expect(process.emit('SIGTERM', 'SIGTERM')).toBe(true);
      }),
    ),
  ).rejects.toThrow('The test session was cancelled.');
  await withWorkspaceTestLock({ operation: 'after repeated cancellation', repositoryRoot }, async () => {});
});
