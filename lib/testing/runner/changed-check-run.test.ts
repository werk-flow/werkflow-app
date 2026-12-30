import { expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { withTestSession } from '../local-stack/test-session';
import { staticGates } from '../selection/test-groups';
import { temporaryDirectory } from '../temporary-directory';
import { changedCheckSteps } from './changed-check-run';
import { hasFlock } from './heavy-slot';
import { HEAVY_SLOT_VARIABLE } from './unit-run-weight';
import { withWorkspaceTestLock } from './workspace-test-lock';

const runnerPath = new URL('./changed-check-run.ts', import.meta.url).pathname;
const lockPath = new URL('./workspace-test-lock.ts', import.meta.url).pathname;
const sessionPath = new URL('../local-stack/test-session.ts', import.meta.url).pathname;

async function launchChangedCheck(
  repositoryRoot: string,
  program: string,
  env: Record<string, string> = { CI: 'true' },
) {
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
    { cwd: repositoryRoot, env: { ...process.env, ...env }, stdout: 'pipe', stderr: 'pipe' },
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
  const steps = changedCheckSteps({ formatted, linted, auditsDependencies: true, unitTests: [] }, 'bun');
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
  const empty = changedCheckSteps({ formatted: [], linted: [], auditsDependencies: false, unitTests: [] });
  expect(empty.map(({ name }) => name)).not.toContain('static:format');
  expect(empty.map(({ name }) => name)).not.toContain('static:lint');
  // An advisory published overnight stops no push that did not bring it in.
  expect(empty.map(({ name }) => name)).not.toContain('static:dependencies');
});

test('a unit selection too large for this machine runs the whole suite through test:verify, which sends it to Boat', () => {
  const unitTests = (count: number) => Array.from({ length: count }, (_, index) => `./lib/t${index}.test.ts`);
  const unitStep = (count: number) =>
    changedCheckSteps(
      { formatted: [], linted: [], auditsDependencies: false, unitTests: unitTests(count) },
      'bun',
    ).find(({ name }) => name.startsWith('unit'));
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
    const steps = changedCheckSteps({ formatted: [], linted: [], auditsDependencies: false, unitTests: [] });
    process.exitCode = await runChangedCheck(steps.filter(({ name }) => name === 'static:unused'), repositoryRoot);
  `,
  );
  expect(result.code, result.output).toBe(1);
  expect(result.output).toContain('FAIL static:unused');
});

// werk-flow/werkflow-app#1360: on the PC tsc, eslint and knip ran at once without measured room, passed the
// memory limit of all agent work, and stalled the machine for 43 minutes.
const LARGE = ['static:typecheck', 'static:lint', 'static:unused', 'unit'];
const STEPS = [...LARGE, 'static:docs', 'shared stack'];

/**
 * Runs STEPS on a machine whose load watch reports this room, inside the heavy slot `outerSlot` if one is
 * named; resolves with the most large steps that ran at once.
 */
async function largeStepsAtOnce(availableGib: number, startsTogether: number, outerSlot = '') {
  const repositoryRoot = temporaryDirectory('changed-check-room-');
  const watch = join(repositoryRoot, 'watch.py');
  const room = {
    available: availableGib * 1024 ** 3,
    floor: 0,
    blocked: null,
    alerted: false,
    watching: true,
  };
  // The load line is out of reach, so memory alone decides on any machine that runs this test.
  writeFileSync(
    watch,
    `GB = 1024 ** 3\nDISK_LINUX = 40 * GB\nDISK_MAC = 12 * GB\nCLEAR_LOAD_PER_CORE = 1000000\nprint(${JSON.stringify(JSON.stringify(room))})\n`,
  );
  let started = 0;
  let running = 0;
  let most = 0;
  const together = Promise.withResolvers<void>();
  // Each step reports its start and its end here. The first ones wait until all that may start together have.
  using server = Bun.serve({
    port: 0,
    async fetch(request) {
      const { pathname, searchParams } = new URL(request.url);
      const large = LARGE.includes(searchParams.get('step') ?? '');
      if (pathname === '/end') {
        if (large) running -= 1;
        return new Response();
      }
      if (large) most = Math.max(most, (running += 1));
      started += 1;
      if (started === startsTogether) together.resolve();
      await together.promise;
      return new Response();
    },
  });
  const step = `
    const step = '?step=' + encodeURIComponent(process.argv[1]);
    await fetch('${server.url.origin}/start' + step);
    await fetch('${server.url.origin}/end' + step);`;
  const result = await launchChangedCheck(
    repositoryRoot,
    `require("node:fs").statfsSync = () => ({bavail: 64, bsize: 1024 ** 3});
    process.exitCode = await runChangedCheck(${JSON.stringify(STEPS)}.map((name) => ({
      name, command: [process.execPath, '-e', ${JSON.stringify(step)}, name],
    })), repositoryRoot);`,
    {
      CI: '',
      [HEAVY_SLOT_VARIABLE]: outerSlot,
      WERKFLOW_HEAVY_SLOT_DIR: join(repositoryRoot, 'slots'),
      WERKFLOW_LOAD_WATCH: watch,
    },
  );
  expect(result.code, result.output).toBe(0);
  for (const name of STEPS) expect(result.output).toContain(`pass ${name} (`);
  return most;
}

// A machine without flock runs no check:changed (heavy-slot.test.ts).
if (hasFlock()) {
  test('without measured room the large steps take turns beside the small ones', async () => {
    // One large step starts beside the two small ones.
    expect(await largeStepsAtOnce(8, 3)).toBe(1);
  });

  // werk-flow/werkflow-app#1550: `bun scripts/heavy.ts -- <script>` held the slot, and the check inside it
  // ran every step at once.
  test("inside another command's heavy slot the large steps take turns", async () => {
    expect(await largeStepsAtOnce(8, 3, '0')).toBe(1);
  });

  test('with measured room every step runs at once', async () => {
    expect(await largeStepsAtOnce(10, STEPS.length)).toBe(LARGE.length);
  });
}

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
    const steps = changedCheckSteps({ formatted: [], linted: [], auditsDependencies: false, unitTests: Array(301) }, './fake-bun');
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
