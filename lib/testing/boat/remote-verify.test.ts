// Rule test: a stalled install must release the Boat machine and leave its log on the workstation.
// check:changed scans scripts/boat/remote-verify.sh
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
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
