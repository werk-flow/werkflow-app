// Rule test: a stalled install must release the Boat machine and leave its log on the workstation.
// check:changed scans scripts/boat/remote-verify.sh
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { temporaryDirectory } from '../temporary-directory';

function runInstall(command: string) {
  const home = temporaryDirectory('boat-install-');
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
  expect(result.status).toBe(91);
  expect(result.stdout).toEndWith('[boat] done, exit 91\n');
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
