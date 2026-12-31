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

// macOS's timeout notes every end, not only the signals it sends.
const macTimeout = `"${Bun.which('timeout')}" "$@"; code=$?; echo "timeout: child terminated: pid=1, exit=$code" >&2; exit $code`;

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
