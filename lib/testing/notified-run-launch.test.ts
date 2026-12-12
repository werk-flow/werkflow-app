import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { temporaryDirectory } from './temporary-directory';

const script = resolve(import.meta.dir, '../../scripts/run-notified.ts');

test.each(['available', 'missing', 'failing'])('launches the supervisor with systemd-run %s', (systemd) => {
  const directory = temporaryDirectory('notified-run-launch-');
  writeFileSync(join(directory, 't3'), '#!/bin/sh\necho \'{"thread":{"activeRunId":"run-1"}}\'\n', {
    mode: 0o755,
  });
  if (systemd !== 'missing') {
    const launchCommand =
      systemd === 'available'
        ? `while [ "$#" -gt 0 ] && [ "$1" != -- ]; do
  case "$1" in
    --property=StandardInput=file:*) input=\${1#--property=StandardInput=file:} ;;
  esac
  shift
done
shift || exit 1
exec 3< "\${input:-/dev/null}" || exit 1
HOME=/manager-home "$@" <&3 3<&- &
`
        : 'exit 1\n';
    writeFileSync(
      join(directory, 'systemd-run'),
      `#!/bin/sh\nprintf '%s\\n' "$@" > systemd-arguments\n${launchCommand}`,
      { mode: 0o755 },
    );
  }
  const value = 'a value with $PATH, %n and =';
  const exportedFunction = '() { echo exported; }';
  const run = spawnSync(
    process.execPath,
    [
      script,
      '--began',
      'never printed',
      '--',
      process.execPath,
      '-e',
      'console.log(JSON.stringify([process.cwd(), process.env.WF_PROBE, process.env.HOME ?? null, process.env["BASH_FUNC_wf_probe%%"]]));',
    ],
    {
      cwd: directory,
      encoding: 'utf8',
      env: {
        NODE_ENV: 'test',
        PATH: directory,
        T3CODE_THREAD_ID: 'thread-1',
        WERKFLOW_UNHEARD_RUNS_DIR: join(directory, 'unheard'),
        WF_PROBE: value,
        'BASH_FUNC_wf_probe%%': exportedFunction,
      },
    },
  );
  const runs = join(directory, '.agent-logs', 'notified-runs');
  const [id = ''] = readdirSync(runs);
  const unit = `run-notified-${id}.service`;
  const usesSystemd = process.platform === 'linux' && systemd === 'available';
  expect(run.status, run.stderr).toBe(0);
  expect(run.stdout).toContain(usesSystemd ? `systemd user unit ${unit}` : 'with the detached launcher');
  expect(run.stdout).toContain(JSON.stringify([realpathSync(directory), value, null, exportedFunction]));
  expect(readdirSync(join(runs, id))).not.toContain('environment');
  if (process.platform === 'linux' && systemd !== 'missing') {
    const args = readFileSync(join(directory, 'systemd-arguments'), 'utf8').trimEnd().split('\n');
    expect(args).toContain('--user');
    expect(args).toContain('--collect');
    expect(args).toContain(`--unit=${unit}`);
    expect(args).toContain('--same-dir');
    expect(args.some((arg) => arg.startsWith('--property=StandardInput=file:/proc/'))).toBe(true);
    expect(args.some((arg) => arg.startsWith('--setenv='))).toBe(false);
    expect(args.join('\n')).not.toContain(value);
  }
});
