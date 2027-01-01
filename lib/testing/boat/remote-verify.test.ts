// Rule test: a stalled install must release the Boat machine and leave its log on the workstation.
// check:changed scans scripts/boat/remote-verify.sh
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { temporaryDirectory } from '../temporary-directory';

// A reworded line must fail here. A slice without its end would run the whole setup on this machine.
function at(source: string, line: string) {
  const index = source.indexOf(line);
  expect(index).toBeGreaterThan(0);
  return index;
}

function runInstall(command: string, exit: 90 | 91) {
  const home = temporaryDirectory('boat-install-');
  writeFileSync(join(home, 'bun'), `#!/usr/bin/env bash\n${command}\n`, { mode: 0o755 });
  // Run the real install with its setup functions, without checking out a repository or starting Docker.
  const source = readFileSync(join(import.meta.dir, '../../../scripts/boat/remote-verify.sh'), 'utf8');
  const functions = source.slice(0, at(source, 'phase "checking out'));
  const install = source.slice(at(source, 'phase "installing'), at(source, 'bun scripts/boat/check-tree'));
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

test('a hung install leaves no running child when the parent ignores TERM', () => {
  const { home, output } = runInstall(
    `
    echo "install started" >&2
    ${block}
    trap '' TERM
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
});

test.each([1, 137])('an early install failure with exit %i keeps the original diagnosis', (code) => {
  const { output } = runInstall(`echo "bad lockfile"; exit ${code}`, 90);
  expect(output).toContain('bad lockfile');
  expect(output).toContain('[boat] setup failed: bun install\n');
});

// Linux only, as every Boat machine: the check reads /proc. It asks timeout to end it, as its limit does
// through the same signal, so nothing here races a clock, and waits on a pipe nobody writes to. It ignores
// TERM and asks once more, which kills it. Without timeout as its parent, or where the limits it was
// started with are missing, none or longer than the check may hold a machine, it ends as exit 9.
test.skipIf(process.platform !== 'linux')(
  'the check before the checkout hangs and ignores TERM: the run goes on',
  () => {
    const home = temporaryDirectory('boat-early-');
    const check = `[ "$(cat /proc/$PPID/comm)" = timeout ] || exit 9
      mapfile -d '' -t given < /proc/$PPID/cmdline
      for limit in "\${given[1]#--kill-after=}" "\${given[2]}"; do [ "$limit" -gt 0 ] && [ "$limit" -le 20 ] || exit 9; done
      trap 'kill -ALRM $PPID' TERM
      mkfifo never; kill -ALRM $PPID; read -r _ < never; read -r _ < never`;
    writeFileSync(join(home, 'bun'), `#!/usr/bin/env bash\n${check}\n`, { mode: 0o755 });
    const source = readFileSync(join(import.meta.dir, '../../../scripts/boat/remote-verify.sh'), 'utf8');
    const script = `set -a\n${source.slice(0, at(source, "# The checkout takes the workstation's form"))}`;
    const { stdout } = spawnSync(
      'bash',
      ['-c', `${script}\necho "the checkout begins after exit $early_code"`, 'bash', home, 'head', 'main'],
      {
        cwd: home,
        encoding: 'utf8',
        env: { ...process.env, HOME: home, PATH: `${home}:${process.env.PATH}` },
      },
    );
    expect(stdout).toEndWith('the checkout begins after exit 137\n');
  },
);

test('a run whose results cannot be packed fails, whatever its groups did', () => {
  const home = temporaryDirectory('boat-pack-');
  const source = readFileSync(join(import.meta.dir, '../../../scripts/boat/remote-verify.sh'), 'utf8');
  const pack = source.slice(at(source, 'if ! tar --create'));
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
