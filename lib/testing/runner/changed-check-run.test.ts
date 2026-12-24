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

// werk-flow/werkflow-app#1360: on the PC tsc, eslint and knip ran at once without measured room, passed the
// memory limit of all agent work, and stalled the machine for 43 minutes.
test.skipIf(!hasFlock())(
  'the large steps take turns without measured room, and run at once with it',
  async () => {
    const large = ['static:typecheck', 'static:lint', 'static:unused', 'unit'];
    const names = [...large, 'static:docs', 'shared stack'];
    const overlaps = async (availableGib: number) => {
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
      writeFileSync(watch, `CLEAR_LOAD_PER_CORE = 1000000\nprint(${JSON.stringify(JSON.stringify(room))})\n`);
      const log = join(repositoryRoot, 'steps');
      // A step waits until every step that may run beside it has started, so no timing decides the test.
      const beside = availableGib < 9 ? 3 : names.length;
      const step = `
        import { appendFileSync, readFileSync } from 'node:fs';
        const [name, log, beside] = process.argv.slice(1);
        appendFileSync(log, 'start ' + name + '\\n');
        const running = () => {
          const lines = readFileSync(log, 'utf8').trim().split('\\n');
          return lines.filter((line) => line.startsWith('start')).length;
        };
        while (running() < Number(beside)) await Bun.sleep(5);
        appendFileSync(log, 'end ' + name + '\\n');`;
      const result = await launchChangedCheck(
        repositoryRoot,
        `const steps = ${JSON.stringify(names)}.map((name) => ({
          name, command: [process.execPath, '-e', ${JSON.stringify(step)}, name, ${JSON.stringify(log)}, ${JSON.stringify(String(beside))}],
        }));
        process.exitCode = await runChangedCheck(steps, repositoryRoot);`,
        {
          CI: '',
          [HEAVY_SLOT_VARIABLE]: '',
          WERKFLOW_HEAVY_SLOT_DIR: join(repositoryRoot, 'slots'),
          WERKFLOW_LOAD_WATCH: watch,
        },
      );
      expect(result.code, result.output).toBe(0);
      // The outcomes keep the step order, however the steps ran.
      expect([...result.output.matchAll(/pass (.+) \(/g)].map(([, name]) => name)).toEqual(
        availableGib < 9
          ? names
          : ['static:typecheck', 'static:lint', 'static:unused', 'static:docs', 'shared stack', 'unit'],
      );
      let running = 0;
      let most = 0;
      for (const line of readFileSync(log, 'utf8').trim().split('\n')) {
        const [event = '', ...name] = line.split(' ');
        if (!large.includes(name.join(' '))) continue;
        running += event === 'start' ? 1 : -1;
        most = Math.max(most, running);
      }
      return { most, output: result.output };
    };
    const short = await overlaps(8);
    expect(short.most).toBe(1);
    expect(short.output).toContain('so the large ones run one after another');
    const roomy = await overlaps(10);
    expect(roomy.most).toBe(large.length);
    expect(roomy.output).not.toContain('one after another');
  },
);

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
