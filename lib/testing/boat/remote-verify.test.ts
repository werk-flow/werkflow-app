// Rule test: a stalled install must release the Boat machine and leave its log on the workstation.
// check:changed scans scripts/boat/{remote-verify.sh,machine-speed.ts}
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from '../../zod';
import { temporaryDirectory } from '../temporary-directory';

function runInstall(command: string, exit: 90 | 91, timeout?: string) {
  const home = temporaryDirectory('boat-install-');
  if (timeout) writeFileSync(join(home, 'timeout'), `#!/usr/bin/env bash\n${timeout}\n`, { mode: 0o755 });
  writeFileSync(join(home, 'bun'), `#!/usr/bin/env bash\n${command}\n`, { mode: 0o755 });
  // Run the real install with its setup functions, without checking out a repository or starting Docker.
  const source = readFileSync(join(import.meta.dir, '../../../scripts/boat/remote-verify.sh'), 'utf8');
  const functions = source.slice(0, source.indexOf('phase "checking out'));
  const install = source.slice(
    source.indexOf('phase "installing'),
    source.indexOf('bun scripts/boat/check-tree'),
  );
  const script = `${functions}\nexport setup_pid=$$\ninstall_limit=1\nkill_after=0.1\n${install}`;
  const result = spawnSync('bash', ['-c', script, 'bash', home, 'head', 'main'], {
    cwd: home,
    encoding: 'utf8',
    env: { NODE_ENV: process.env.NODE_ENV, HOME: home, PATH: `${home}:${process.env.PATH}` },
  });
  expect(result.status).toBe(exit);
  expect(result.stdout).toEndWith(`[boat] done, exit ${exit}\n`);
  return { home, output: result.stdout + result.stderr };
}

// On the fails-first base the setup shell runs bun directly. Refuse to block without a supervisor.
const block = 'if [ "$PPID" = "$setup_pid" ]; then exit 1; fi; mkfifo blocked';

test.each(["trap 'exit 1' TERM", "trap '' TERM"])(
  'a hung install leaves no running child when the parent runs %s',
  (trap) => {
    const { home, output } = runInstall(
      `
      echo "install started" >&2
      ${block}
      ${trap}
      (trap '' TERM; cat < blocked) &
      echo $! > child
      wait
    `,
      91,
    );
    expect(output).toContain('install started');
    expect(output).toContain('[boat] setup failed: bun install timed out after 1s');
    const pid = readFileSync(join(home, 'child'), 'utf8').trim();
    const state = spawnSync('ps', ['-p', pid, '-o', 'stat='], { encoding: 'utf8' });
    // PID 1 may still have to reap a dead child. Clean up a live one on regression.
    expect(state.stderr).toBe('');
    if (state.stdout.trim() && !state.stdout.trim().startsWith('Z')) process.kill(Number(pid), 'SIGKILL');
    expect(state.stdout.trim()).toMatch(/^(Z.*)?$/);
  },
);

test('new network interfaces get no address before the first container can start', () => {
  const home = temporaryDirectory('boat-network-');
  const source = readFileSync(join(import.meta.dir, '../../../scripts/boat/remote-verify.sh'), 'utf8');
  for (const command of ['docker', 'sudo', 'bunx'])
    writeFileSync(join(home, command), `#!/usr/bin/env bash\necho "${command} $*" >> "$HOME/calls"\n`, {
      mode: 0o755,
    });
  const functions = source.slice(0, source.indexOf('phase "checking out'));
  const stack = source.slice(
    source.indexOf('phase "loading the stack'),
    source.indexOf('# The status output'),
  );
  const { status } = spawnSync('bash', ['-c', `${functions}\n${stack}`, 'bash', home, 'head', 'main'], {
    cwd: home,
    encoding: 'utf8',
    env: { ...process.env, HOME: home, PATH: `${home}:${process.env.PATH}` },
  });
  expect(status).toBe(0);
  const calls = readFileSync(join(home, 'calls'), 'utf8').split('\n');
  const setting = calls.indexOf('sudo sysctl -q -w net.ipv6.conf.default.disable_ipv6=1');
  expect(setting).toBeGreaterThanOrEqual(0);
  expect(setting).toBeLessThan(calls.findIndex((call) => call.startsWith('bunx supabase start')));
});

test('a silent install timeout says that no log was available', () => {
  const { output } = runInstall(`${block}; cat < blocked`, 91);
  expect(output).toContain('No log for bun install');
  expect(output).toContain('bun install timed out after 1s');
});

// macOS's timeout notes every end, not only the signals it sends.
const macTimeout = `"${Bun.which('timeout')}" "$@"; code=$?; echo "timeout: child terminated: pid=1, exit=$code" >&2; exit $code`;

test.each([
  [1, undefined],
  [124, undefined],
  [137, undefined],
  [124, macTimeout],
  [137, macTimeout],
])('an early install failure with exit %i keeps the original diagnosis', (code, timeout) => {
  const { output } = runInstall(`echo "bad lockfile"; exit ${code}`, 90, timeout);
  expect(output).toContain('bad lockfile');
  expect(output).toContain('[boat] setup failed: bun install\n');
  expect(output).not.toContain('timed out');
});

test('a run whose results cannot be packed fails, whatever its groups did', () => {
  const home = temporaryDirectory('boat-pack-');
  const source = readFileSync(join(import.meta.dir, '../../../scripts/boat/remote-verify.sh'), 'utf8');
  const pack = source.slice(source.indexOf('if ! tar --create'));
  const packed = (list: string) => {
    writeFileSync(join(home, 'results.list'), list);
    return spawnSync('bash', ['-c', `code=0\n${pack}`], {
      cwd: home,
      encoding: 'utf8',
      env: { ...process.env, HOME: home },
    });
  };
  expect(packed('results.list\0').status).toBe(0);
  const { status, stdout } = packed('results.list\0gone\0');
  expect(status).toBe(1);
  expect(stdout).toEndWith('[boat] done, exit 1\n');
});

const speedSchema = z.object({
  probeMs: z.number(),
  early: z.object({ probesMs: z.array(z.number()), seconds: z.number(), error: z.string().nullable() }),
  setupSeconds: z.record(z.string(), z.number()),
});

// The check asks timeout to end it, as its limit does through the same signal, so nothing here races a
// clock. It then waits on a pipe nobody writes to.
const hangs = 'mkfifo never; echo 31; echo 1048; kill -ALRM $PPID; read -r _ < never';
// It ignores TERM and asks once more, which kills it. Where no kill would follow, it ends as exit 9.
const ignoresTerm = `trap 'grep -q kill-after /proc/$PPID/cmdline || exit 9; kill -ALRM $PPID' TERM; ${hangs}; read -r _ < never`;

// Linux only, as every Boat machine: machine-speed.ts reads /proc.
test.skipIf(process.platform !== 'linux').each<[string, string | undefined, number, string | null]>([
  ['takes seven readings', undefined, 7, null],
  ['has no Bun', 'exit 127', 0, 'exit 127'],
  ['hangs after two readings', hangs, 2, 'stopped, exit 124'],
  ['hangs and ignores TERM', ignoresTerm, 2, 'stopped, exit 137'],
])(
  "the check before the checkout %s: the run goes on, and its report's file says so",
  (_case, bun, readings, error) => {
    const home = temporaryDirectory('boat-early-');
    const report = '.agent-logs/verification/report';
    mkdirSync(join(home, report), { recursive: true });
    if (bun) writeFileSync(join(home, 'bun'), `#!/usr/bin/env bash\n${bun}\n`, { mode: 0o755 });
    else symlinkSync(process.execPath, join(home, 'bun'));
    writeFileSync(join(home, 'memory.log'), '900 2.5\n');
    writeFileSync(join(home, 'evidence-new.txt'), `${report}\n`);
    const repository = join(import.meta.dir, '../../..');
    const source = readFileSync(join(repository, 'scripts/boat/remote-verify.sh'), 'utf8');
    const part = (from: string, to: string) => source.slice(source.indexOf(from), source.indexOf(to));
    // The real check, a setup step and the two calls of machine-speed.ts, without the run between them.
    const script = [
      part('set -uo', 'phase "checking out'),
      'exec 3>&1; timeout() { echo "timeout $1 $2" >&3; command timeout "$@"; }',
      part('phase "checking out', "# The checkout takes the workstation's form"),
      'echo "the checkout begins"; setup_step "fetch main" 5 "$HOME/fetch.log" true',
      `bun() { "${process.execPath}" "${repository}/$1" "\${@:2}"; }`,
      part('bun scripts/boat/machine-speed.ts begin', "# The machine's peak memory"),
      part('bun scripts/boat/machine-speed.ts end', "# A failed browser group's retained"),
    ].join('\n');
    const { status, stdout } = spawnSync('bash', ['-c', script, 'bash', home, 'head', 'main'], {
      cwd: home,
      encoding: 'utf8',
      env: { ...process.env, HOME: home, PATH: `${home}:${process.env.PATH}` },
    });
    expect(status).toBe(0);
    // 18 s and 2 s until the kill: the check holds the checkout for at most 20 s.
    expect(stdout).toContain('timeout --kill-after=2 18\n');
    expect(stdout).toContain('the checkout begins');
    const speed = speedSchema.parse(
      JSON.parse(readFileSync(join(home, report, 'machine-speed.json'), 'utf8')),
    );
    expect(speed.early.probesMs).toHaveLength(readings);
    expect(speed.early.error).toBe(error);
    const printed = /^\[boat\] fetch main took (\d+)s$/m.exec(stdout)?.[1];
    expect(speed.setupSeconds).toEqual({ 'fetch main': Number(printed) });
  },
);
