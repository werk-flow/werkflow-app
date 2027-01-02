import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { saveRecord } from './notified-run';
import { temporaryDirectory } from './temporary-directory';
import { startUserService } from './user-service';

const script = resolve(import.meta.dir, '../../scripts/run-notified.ts');

test('a Linux user service keeps the command arguments literal', () => {
  const bin = temporaryDirectory('user-service-');
  writeFileSync(join(bin, 'systemd-run'), `#!/bin/sh\nprintf '%s\\n' "$@" > '${bin}/arguments'\n`, {
    mode: 0o755,
  });
  const { platform } = process;
  const path = process.env.PATH;
  try {
    Object.defineProperty(process, 'platform', { value: 'linux' });
    process.env.PATH = bin;
    expect(startUserService([process.execPath, script, 'a $variable'])).toBe(true);
  } finally {
    process.env.PATH = path;
    Object.defineProperty(process, 'platform', { value: platform });
  }
  const args = readFileSync(join(bin, 'arguments'), 'utf8').trimEnd().split('\n');
  expect(args).toContain('--user');
  expect(args.slice(args.indexOf('--') + 1)).toEqual([process.execPath, script, 'a $$variable']);
});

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
      'console.log(JSON.stringify([process.cwd(), process.env.WF_PROBE, process.env.HOME ?? null, process.env["BASH_FUNC_wf_probe%%"], process.env.T3CODE_CLAUDE_CLI ?? null]));',
    ],
    {
      cwd: directory,
      encoding: 'utf8',
      env: {
        NODE_ENV: 'test',
        PATH: directory,
        T3CODE_THREAD_ID: 'thread-1',
        // T3 Code kills every process with this marker when it closes the agent's idle session.
        T3CODE_CLAUDE_CLI: 'session-marker',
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
  expect(run.stdout).toContain(
    JSON.stringify([realpathSync(directory), value, null, exportedFunction, null]),
  );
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

// T3 takes a message to a thread with an open question as the answer, often in the owner's place.
test('resends no unheard run to a thread with an open question, and keeps it on the list', () => {
  const directory = temporaryDirectory('notified-run-launch-');
  const unheard = join(directory, 'unheard');
  mkdirSync(unheard);
  writeFileSync(
    join(directory, 't3'),
    `#!/bin/sh
if [ "$2" = send ]; then echo sent > wake.txt; exit 0; fi
echo '{"thread":{"activeRunId":"run-1","pendingRequestCount":1}}'
`,
    { mode: 0o755 },
  );
  const unheardPath = join(unheard, 'earlier.json');
  saveRecord({
    command: ['bun', 'run', 'test:verify'],
    thread: 'thread-1',
    log: join(directory, 'earlier.log'),
    recordPath: join(directory, 'earlier.json'),
    unheardPath,
    startedAt: '2026-11-06T10:00:00.000Z',
    supervisorPid: null,
    outcome: { exitCode: 3, signal: null, endedAt: '2026-11-06T10:00:30.000Z' },
    wake: 'failed',
    wakeError: 'server down',
  });
  // A process of its own finds the fake `t3` on its PATH, and starts no supervisor that could outlive the test.
  const resend = spawnSync(
    process.execPath,
    [
      '-e',
      `import { resendUnheardRuns, sendWake } from ${JSON.stringify(join(import.meta.dir, 'notified-run.ts'))};
console.log(resendUnheardRuns(${JSON.stringify(unheard)}, sendWake).join());`,
    ],
    { cwd: directory, encoding: 'utf8', env: { NODE_ENV: 'test', PATH: directory } },
  );
  expect(resend.status, resend.stderr).toBe(0);
  expect(resend.stdout).toContain('thread thread-1 has an open question');
  expect(existsSync(join(directory, 'wake.txt'))).toBe(false);
  expect(existsSync(unheardPath)).toBe(true);
});
