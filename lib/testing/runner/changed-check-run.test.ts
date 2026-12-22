import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gitEnvironment } from '../boat/git-environment';
import { withTestSession } from '../local-stack/test-session';
import { staticGates } from '../selection/test-groups';
import { temporaryDirectory } from '../temporary-directory';
import { changedCheckSteps } from './changed-check-run';
import { hasFlock } from './heavy-slot';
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
  const local = (count: number) => ({
    name: 'unit',
    command: ['bun', 'scripts/run-unit-tests.ts', ...unitTests(count)],
  });
  expect(unitStep(50)).toEqual(local(50));
  for (const count of [51, 300]) {
    expect(unitStep(count)).toEqual({
      name: 'unit:all',
      command: ['bun', 'run', 'test:verify', '--group', 'unit:all'],
      fallback: local(count),
    });
  }
  expect(unitStep(301)).toEqual({
    name: 'unit:all',
    command: ['bun', 'run', 'test:verify', '--group', 'unit:all'],
  });
  expect(unitStep(0)).toBeUndefined();
});

// Run the real queue in a private directory. The simulated Boat job takes slot 0 after the
// local gate, so waiting for Boat before releasing that slot would deadlock even on a larger host.
async function unitRun(scenario: 'dirty' | 'local' | 'unavailable' | 'failed' | 'cancel') {
  const root = temporaryDirectory('changed-unit-');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, env: gitEnvironment() });
  git('init', '-q');
  writeFileSync(join(root, '.gitignore'), '.agent-logs/\nscripts/\n');
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ scripts: { 'test:verify': 'bun .agent-logs/verify.ts' } }),
  );
  git('add', '.gitignore', 'package.json');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '--no-gpg-sign', '-qm', 'base');
  if (scenario === 'dirty') writeFileSync(join(root, 'edit'), 'untracked');
  const localStep = (marker: string) => `
    if (process.env.WERKFLOW_HEAVY_SLOT !== '0') process.exit(1);
    require('node:fs').writeFileSync('.agent-logs/${marker}', '');
  `;
  const verify = `
    import { assertWorkspaceTestLock } from ${JSON.stringify(lockPath)};
    import { watch, existsSync, writeFileSync } from 'node:fs';
    import { execFileSync } from 'node:child_process';
    if (process.env.WERKFLOW_HEAVY_SLOT || process.env.WERKFLOW_CHANGED_UNIT_FALLBACK !== '1') process.exit(2);
    assertWorkspaceTestLock(process.cwd());
    await new Promise(done => {
      const check = () => {
        if (!existsSync('.agent-logs/local')) return;
        watcher.close();
        done();
      };
      const watcher = watch('.agent-logs', check);
      check();
    });
    execFileSync('flock', ['.agent-logs/slot-0', 'true']);
    assertWorkspaceTestLock(process.cwd());
    console.log('Boat still running after release');
    if (${scenario === 'cancel'}) {
      let signals = 0;
      process.on('SIGTERM', async () => {
        if (++signals > 1) return;
        // Deleting a machine is asynchronous. Let any signal forwarded by bun run arrive too.
        await Bun.spawn([process.execPath, '-e', '']).exited;
        assertWorkspaceTestLock(process.cwd());
        writeFileSync('.agent-logs/deleted', String(signals));
        process.exit(1);
      });
      process.kill(Number(process.env.CHECK_PID), 'SIGTERM');
      setInterval(() => {}, 1000);
    } else {
      console.log('Boat is unavailable');
      process.exit(${scenario === 'unavailable' ? 75 : 1});
    }
  `;
  mkdirSync(join(root, '.agent-logs'));
  mkdirSync(join(root, 'scripts'));
  writeFileSync(join(root, '.agent-logs/verify.ts'), verify);
  writeFileSync(join(root, 'scripts/run-unit-tests.ts'), localStep('unit'));
  const result = await launchChangedCheck(
    root,
    `
    Object.assign(process.env, {
      CI: '', WERKFLOW_BOAT_MACHINE: '', WERKFLOW_VERIFY_LOCAL: '${scenario === 'local' ? '1' : ''}',
      WERKFLOW_HEAVY_SLOT: '', WERKFLOW_HEAVY_SLOT_DIR: repositoryRoot + '/.agent-logs',
      WERKFLOW_LOAD_WATCH: repositoryRoot + '/absent', CHECK_PID: String(process.pid)
    });
    const steps = changedCheckSteps({formatted: [], linted: [], unitTests: Array(51).fill('test.ts')});
    process.exitCode = await runChangedCheck([
      { name: 'gate', command: [process.execPath, '-e', ${JSON.stringify(localStep('local'))}] },
      ...steps.filter(step => step.name.startsWith('unit')),
    ], repositoryRoot);
  `,
  );
  await withWorkspaceTestLock({ operation: 'after unit', repositoryRoot: root }, async () => {});
  expect(readFileSync(join(root, '.agent-logs/slot-0'), 'utf8')).toBe('');
  return {
    ...result,
    ranUnit: existsSync(join(root, '.agent-logs/unit')),
    cleanupSignals: scenario === 'cancel' ? readFileSync(join(root, '.agent-logs/deleted'), 'utf8') : '',
  };
}

if (hasFlock()) {
  test.each(['dirty', 'local'] as const)(
    'a %s tree runs the selection in the local slot and prints why',
    async (scenario) => {
      const result = await unitRun(scenario);
      expect(result.code, result.output).toBe(0);
      expect(result.output).toContain(scenario === 'dirty' ? 'differ from HEAD' : 'WERKFLOW_VERIFY_LOCAL=1');
      expect(result.ranUnit).toBe(true);
      expect(result.output).not.toContain('Boat still running');
    },
  );

  test('late Boat unavailability reacquires the only slot after the local gate releases it', async () => {
    const result = await unitRun('unavailable');
    expect(result.code, result.output).toBe(0);
    expect(result.output).toContain('Boat still running after release');
    expect(result.output).toContain('pass unit (');
    expect(result.ranUnit).toBe(true);
  });

  test('a Boat test failure fails the check even if its output mentions unavailability', async () => {
    const result = await unitRun('failed');
    expect(result.code, result.output).toBe(1);
    expect(result.output).toContain('Boat still running after release');
    expect(result.output).toContain('FAIL unit:all');
    expect(result.ranUnit).toBe(false);
  });

  test('SIGTERM reaches Boat once and lets it delete the machine under the workspace lock', async () => {
    const result = await unitRun('cancel');
    expect(result.code, result.output).toBe(1);
    expect(result.cleanupSignals, result.output).toBe('1');
    expect(result.ranUnit).toBe(false);
  });
}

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
