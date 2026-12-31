import { expect, test } from 'bun:test';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import {
  closeSync,
  constants,
  createReadStream,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  deliverWake,
  exitCodeOf,
  markHeard,
  parseRunArguments,
  readRecord,
  resendUnheardRuns,
  saveRecord,
  settleWake,
  WAKE_RETRY_WAITS_MILLISECONDS,
  type RunRecord,
  type WakeDependencies,
} from './notified-run';
import { errorCode } from './runner/error-code';
import { temporaryDirectory } from './temporary-directory';

function runRecord(
  directory: string,
  unheardDirectory: string,
  changes: Partial<RunRecord> = {},
  entryName = 'run-1',
): RunRecord {
  const log = join(directory, 'output.log');
  writeFileSync(log, '');
  return {
    command: ['bun', 'run', 'test:verify'],
    thread: 'thread-1',
    log,
    recordPath: join(directory, 'run.json'),
    unheardPath: join(unheardDirectory, `${entryName}.json`),
    startedAt: '2026-11-06T10:00:00.000Z',
    supervisorPid: 4242,
    outcome: { exitCode: 3, signal: null, endedAt: '2026-11-06T10:00:30.000Z' },
    wake: 'pending',
    wakeError: null,
    ...changes,
  };
}

const noWait = (): Promise<void> => Promise.resolve();

test('an explicit --thread wins over the thread of the environment', () => {
  const parsed = parseRunArguments(['--began', 'b', '--thread', 'thread-flag', '--', 'x'], 'thread-env');
  expect(parsed.kind === 'run' && parsed.options.thread).toBe('thread-flag');
});

test.each([
  [
    'a shell line that can hide a pipe',
    ['--began', 'b', '--', 'bash', '-c', 'x | tail -1'],
    'thread',
    'shell line',
  ],
  ['a clustered login flag', ['--began', 'b', '--', 'bash', '-lc', 'x | tail -1'], 'thread', 'shell line'],
  ['a clustered errexit flag', ['--began', 'b', '--', 'sh', '-ec', 'x | tail -1'], 'thread', 'shell line'],
  [
    'a shell by full path with an option before the flag',
    ['--began', 'b', '--', '/bin/bash', '-o', 'pipefail', '-c', 'x'],
    'thread',
    'shell line',
  ],
  [
    'a shell line behind timeout',
    ['--began', 'b', '--', 'timeout', '9', 'bash', '-c', 'x'],
    'thread',
    'shell line',
  ],
])('a run with %s is refused before it starts', (_name, argumentList, thread, reason) => {
  const parsed = parseRunArguments(argumentList, thread);
  expect(parsed.kind).toBe('refused');
  expect(parsed.kind === 'refused' && parsed.reason).toContain(reason);
});

test('a signal death reports the shell exit code', () => {
  expect(exitCodeOf(0, null)).toBe(0);
  expect(exitCodeOf(7, null)).toBe(7);
  expect(exitCodeOf(null, 'SIGTERM')).toBe(143);
  expect(exitCodeOf(null, 'SIGKILL')).toBe(137);
});

test('a wake stops at the first attempt that goes through', async () => {
  const directory = temporaryDirectory('notified-run-');
  const answers = ['server restarting', null];
  const sent: string[] = [];
  const failure = await deliverWake(
    (thread) => {
      sent.push(thread);
      return answers.shift() ?? null;
    },
    [runRecord(directory, directory)],
    noWait,
  );
  expect(failure).toBeNull();
  expect(sent).toEqual(['thread-1', 'thread-1']);
});

test('a wake that never goes through returns its failure and writes each attempt to the log', async () => {
  const directory = temporaryDirectory('notified-run-');
  const record = runRecord(directory, directory);
  const failure = await deliverWake(() => 'Thread gone', [record], noWait);
  expect(failure).toBe('Thread gone');
  expect(readFileSync(record.log, 'utf8').match(/wake failed: Thread gone/g)).toHaveLength(
    WAKE_RETRY_WAITS_MILLISECONDS.length,
  );
});

test('a run still under its supervisor is left alone', () => {
  const directory = temporaryDirectory('notified-run-');
  const unheard = temporaryDirectory('notified-run-');
  const record = runRecord(directory, unheard, { outcome: null });
  saveRecord(record);
  const lines = resendUnheardRuns(
    unheard,
    () => {
      throw new Error('A live run must not be woken for.');
    },
    () => true,
  );
  expect(lines).toEqual([]);
  expect(existsSync(record.unheardPath)).toBe(true);
});

test('an unreadable entry is reported and stops no other run', () => {
  const unheard = temporaryDirectory('notified-run-');
  writeFileSync(join(unheard, 'broken.json'), '{');
  const record = runRecord(temporaryDirectory('notified-run-'), unheard, { wake: 'failed' });
  saveRecord(record);
  const lines = resendUnheardRuns(
    unheard,
    () => null,
    () => false,
  );
  expect(lines).toEqual([expect.stringContaining('broken.json')]);
  expect(existsSync(record.unheardPath)).toBe(false);
});

test('a record whose supervisor has not saved its pid yet is starting, not dead, for a minute', () => {
  const unheard = temporaryDirectory('notified-run-');
  const startedAt = '2026-11-06T10:00:00.000Z';
  const started = Date.parse(startedAt);
  saveRecord(
    runRecord(temporaryDirectory('notified-run-'), unheard, {
      startedAt,
      supervisorPid: null,
      outcome: null,
    }),
  );
  const sent: string[] = [];
  const send = (_thread: string, message: string): string | null => {
    sent.push(message);
    return null;
  };
  const dead = (): boolean => false;
  // The 2026-11-06 race: a second run in that gap told the first run's thread it had died.
  resendUnheardRuns(unheard, send, dead, () => started + 59_000);
  expect(sent).toEqual([]);
  resendUnheardRuns(unheard, send, dead, () => started + 61_000);
  expect(sent).toHaveLength(1);
});

test('the next run drops a run its thread heard, and resends the rest as one wake per thread', () => {
  const unheard = temporaryDirectory('notified-run-');
  const dead: Partial<RunRecord> = { wake: 'failed' };
  const heard = runRecord(temporaryDirectory('notified-run-'), unheard, dead, 'run-1');
  markHeard(heard, 'thread-1');
  saveRecord(heard);
  saveRecord(runRecord(temporaryDirectory('notified-run-'), unheard, dead, 'run-2'));
  saveRecord(runRecord(temporaryDirectory('notified-run-'), unheard, dead, 'run-3'));
  saveRecord(
    runRecord(temporaryDirectory('notified-run-'), unheard, { ...dead, thread: 'thread-2' }, 'run-4'),
  );
  const sent: string[] = [];
  const lines = resendUnheardRuns(
    unheard,
    (thread, message) => {
      sent.push(`${thread}: ${message}`);
      return null;
    },
    () => false,
  );
  expect(lines).toEqual([]);
  expect(sent).toHaveLength(2);
  expect(sent.find((message) => message.startsWith('thread-1'))).toContain('2 runs ended');
  expect(readRecord(heard.recordPath).wake).toBe('heard');
  expect(readdirSync(unheard)).toEqual([]);
});

/** A supervisor's world: sends are recorded, the thread is busy for its first `busyChecks` looks. */
function wakeWorld(busyChecks: number, changes: Partial<WakeDependencies> = {}) {
  const sent: string[] = [];
  let looks = 0;
  const dependencies: WakeDependencies = {
    send: (_thread, message) => {
      sent.push(message);
      return null;
    },
    threadBusy: () => {
      looks += 1;
      return looks <= busyChecks;
    },
    supervisorAlive: () => true,
    // A macrotask, so concurrent supervisors interleave as separate processes would.
    wait: () => new Promise((resume) => setImmediate(resume)),
    now: Date.now,
    ...changes,
  };
  return { sent, dependencies };
}

/** An ended run of `thread-1` whose supervisor waits to settle its wake. */
function endedRun(unheard: string, entryName: string, exitCode = 1): RunRecord {
  const record = runRecord(
    temporaryDirectory('notified-run-'),
    unheard,
    { outcome: { exitCode, signal: null, endedAt: '2026-11-06T10:00:30.000Z' } },
    entryName,
  );
  saveRecord(record);
  return record;
}

test('a run heard by another thread or outside T3 still wakes its own thread', async () => {
  const unheard = temporaryDirectory('notified-run-');
  const record = endedRun(unheard, 'run-1');
  markHeard(record, 'thread-2');
  markHeard(record, undefined);
  const { sent, dependencies } = wakeWorld(0);
  await settleWake(record.recordPath, dependencies);
  expect(sent).toHaveLength(1);
});

test('runs that end one after another during one turn give one wake once the turn ended', async () => {
  const unheard = temporaryDirectory('notified-run-');
  const records: RunRecord[] = [];
  const supervisors: Promise<void>[] = [];
  let looks = 0;
  const { sent, dependencies } = wakeWorld(0, {
    threadBusy: () => {
      looks += 1;
      // A second and a third run end while the turn still runs.
      if (looks === 2 || looks === 4) end(`run-${records.length + 1}`);
      return looks <= 6;
    },
  });
  function end(name: string): void {
    const record = endedRun(unheard, name, records.length + 4);
    records.push(record);
    supervisors.push(settleWake(record.recordPath, dependencies));
  }
  end('run-1');
  // A run that ends meanwhile adds its supervisor, so wait until none was added.
  for (let awaited = 0; awaited < supervisors.length; ) {
    awaited = supervisors.length;
    await Promise.all(supervisors);
  }
  expect(records).toHaveLength(3);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toContain('3 runs ended while you were busy');
  for (const record of records) {
    expect(sent[0]).toContain(`Log: ${record.log}`);
    expect(readRecord(record.recordPath).wake).toBe('sent');
  }
  expect(readdirSync(unheard)).toEqual([]);
});

test('the one wake after a turn leaves out the runs the thread heard', async () => {
  const unheard = temporaryDirectory('notified-run-');
  const [heard, first, second] = ['run-1', 'run-2', 'run-3'].map((name) => endedRun(unheard, name));
  if (!heard || !first || !second) throw new Error('Three runs were made.');
  markHeard(heard, 'thread-1');
  const { sent, dependencies } = wakeWorld(3);
  await Promise.all([first, second].map((record) => settleWake(record.recordPath, dependencies)));
  expect(sent).toHaveLength(1);
  expect(sent[0]).toContain('2 runs ended');
  expect(sent[0]).not.toContain(heard.log);
  expect(readRecord(heard.recordPath).wake).toBe('heard');
});

test('a thread that stays busy still gets its wake within a day', async () => {
  const record = endedRun(temporaryDirectory('notified-run-'), 'run-1');
  let clock = 0;
  const { sent, dependencies } = wakeWorld(Number.POSITIVE_INFINITY, {
    now: () => clock,
    wait: (milliseconds) => {
      clock += milliseconds;
      return clock < 24 * 60 * 60_000 ? Promise.resolve() : Promise.reject(new Error('still no wake'));
    },
  });
  await settleWake(record.recordPath, dependencies);
  expect(sent).toHaveLength(1);
});

/** Starts a supervisor that takes its thread's send lock, finds the thread busy, and never acts again. */
async function stuckHolder(record: RunRecord): Promise<void> {
  let lockTaken: () => void = () => undefined;
  const holding = new Promise<void>((resume) => {
    lockTaken = resume;
  });
  void settleWake(
    record.recordPath,
    wakeWorld(1, {
      wait: () => {
        lockTaken();
        return new Promise(() => undefined);
      },
    }).dependencies,
  );
  await holding;
}

test('the send lock of a killed supervisor holds no wake back', async () => {
  const unheard = temporaryDirectory('notified-run-');
  const killed = endedRun(unheard, 'run-1', 4);
  const record = endedRun(unheard, 'run-2', 5);
  await stuckHolder(killed);
  const { sent, dependencies } = wakeWorld(0, { supervisorAlive: () => false });
  await settleWake(record.recordPath, dependencies);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toContain('exit code 4');
  expect(sent[0]).toContain('exit code 5');
});

test('a resend leaves a thread to the supervisor that holds its send lock, whose wake carries every orphaned run once', async () => {
  const unheard = temporaryDirectory('notified-run-');
  const orphan = runRecord(
    temporaryDirectory('notified-run-'),
    unheard,
    { supervisorPid: 999_999, outcome: { exitCode: 7, signal: null, endedAt: '2026-11-06T10:00:30.000Z' } },
    'run-0',
  );
  saveRecord(orphan);
  const failedWake = { exitCode: 8, signal: null, endedAt: '2026-11-06T10:00:30.000Z' };
  saveRecord(
    runRecord(temporaryDirectory('notified-run-'), unheard, { wake: 'failed', outcome: failedWake }, 'run-a'),
  );
  saveRecord(
    runRecord(
      temporaryDirectory('notified-run-'),
      unheard,
      { supervisorPid: 999_999, outcome: null },
      'run-b',
    ),
  );
  const record = endedRun(unheard, 'run-1', 5);
  const sent: string[] = [];
  const send = (_thread: string, message: string): string | null => {
    sent.push(message);
    return null;
  };
  let busy = true;
  const supervisor = settleWake(record.recordPath, {
    ...wakeWorld(0).dependencies,
    send,
    threadBusy: () => busy,
    supervisorAlive: (pid) => pid !== 999_999,
  });
  await new Promise((resume) => setImmediate(resume));
  expect(resendUnheardRuns(unheard, send, (pid) => pid !== 999_999)).toEqual([]);
  expect(sent, 'the resend skipped the locked thread').toEqual([]);
  busy = false;
  await supervisor;
  expect(sent).toHaveLength(1);
  expect(sent[0]).toContain('exit code 7');
  expect(sent[0]).toContain('exit code 5');
  expect(sent[0], 'a failed wake').toContain('exit code 8');
  expect(sent[0], 'a supervisor killed before the end').toContain('exit code is unknown');
  expect(readdirSync(unheard)).toEqual([]);
});

const script = resolve(import.meta.dir, '../../scripts/run-notified.ts');

const exited = (child: ChildProcess): Promise<number | null> =>
  // A process that already ended sends no further event.
  child.exitCode !== null || child.signalCode !== null
    ? Promise.resolve(child.exitCode)
    : new Promise((resolveExit) => child.once('exit', resolveExit));

/** A named pipe: a read waits for its writer, and a write for its reader, with no clock and no file events. */
function namedPipe(path: string): string {
  expect(spawnSync('mkfifo', [path]).status).toBe(0);
  return path;
}

/**
 * Everything written into `pipe` until its writer closes it. A read error comes
 * back as the text, so the assertion on it fails with the error, and a test that
 * failed before it awaited the read leaves no unhandled rejection.
 */
function readPipe(pipe: string): Promise<string> {
  return new Promise((settle) => {
    let text = '';
    createReadStream(pipe, 'utf8')
      .on('data', (chunk) => (text += chunk))
      .on('end', () => settle(text))
      .on('error', (error) => settle(`the pipe could not be read: ${error.message}`));
  });
}

/**
 * Ends a reader still blocked on `pipe`, so a failed test leaves no open read or
 * waiting process: opening for write without blocking fails when nobody reads.
 * A reader that has not opened yet would block later, so the pipe goes away and
 * its open fails instead.
 */
function closePipe(pipe: string): void {
  try {
    closeSync(openSync(pipe, constants.O_WRONLY | constants.O_NONBLOCK));
  } catch (error) {
    if (errorCode(error) !== 'ENXIO') throw error;
    rmSync(pipe, { force: true });
  }
}

/** A command that prints `began`, then waits until the test releases it, then exits with `exitCode`. */
function heldCommand(directory: string, release: string, exitCode: number, before = ''): string {
  const command = join(directory, 'command.sh');
  writeFileSync(command, `#!/bin/sh\n${before}echo began\nread go < "${release}"\nexit ${exitCode}\n`, {
    mode: 0o755,
  });
  return command;
}

/**
 * The supervisor's decision on a run whose thread is idle now, made in-process
 * on the record the real script wrote, with a fixed clock: a heard run settles
 * as heard and sends nothing.
 */
async function settleAsIdle(recordPath: string): Promise<string[]> {
  const sent: string[] = [];
  await settleWake(recordPath, {
    send: (_thread, message) => {
      sent.push(message);
      return null;
    },
    threadBusy: () => false,
    supervisorAlive: () => false,
    wait: () => Promise.resolve(),
    now: () => Date.parse('2026-11-07T12:00:00.000Z'),
  });
  return sent;
}

/** A fake `t3` on PATH: `send` writes the wake to `wakeFile`, `show` reports a busy thread until `idleFile` exists. */
function fakeT3(directory: string): {
  wakeFile: string;
  idleFile: string;
  unheard: string;
  env: NodeJS.ProcessEnv;
} {
  const unheard = join(directory, 'unheard');
  mkdirSync(unheard);
  const wakeFile = join(directory, 'wake.txt');
  const idleFile = join(directory, 'idle');
  const busy = '{"thread":{"activeRunId":"run-1"}}';
  const idle = '{"thread":{"activeRunId":null}}';
  writeFileSync(
    join(directory, 't3'),
    `#!/bin/sh\nif [ "$2" = send ]; then printf '%s' "$4" > "${wakeFile}"; exit 0; fi\n` +
      `if [ -e "${idleFile}" ]; then echo '${idle}'; else echo '${busy}'; fi\n`,
    { mode: 0o755 },
  );
  const env = {
    ...process.env,
    PATH: `${directory}:${process.env.PATH}`,
    T3CODE_THREAD_ID: 'thread-1',
    WERKFLOW_UNHEARD_RUNS_DIR: unheard,
  };
  return { wakeFile, idleFile, unheard, env };
}

function onlyRecordPath(directory: string): string {
  const [runId = ''] = readdirSync(join(directory, '.agent-logs', 'notified-runs'));
  return join(directory, '.agent-logs', 'notified-runs', runId, 'run.json');
}

// Rule test: a harness stops a task by walking its process tree, which `detached` alone does not escape.
test('the real script keeps its supervisor out of the process tree and wakes an idle thread with the exit code', async () => {
  const directory = temporaryDirectory('notified-run-');
  const { wakeFile, idleFile, env } = fakeT3(directory);
  writeFileSync(idleFile, '');
  namedPipe(wakeFile);
  const release = namedPipe(join(directory, 'release'));
  const parentFile = join(directory, 'supervisor-parent.txt');
  const command = heldCommand(directory, release, 6, `ps -o ppid= -p "$PPID" > "${parentFile}"\n`);
  try {
    // Reading starts inside the try, so its finally always closes the pipe.
    const wake = readPipe(wakeFile);
    const foreground = spawn(process.execPath, [script, '--began', 'began', '--', command], {
      cwd: directory,
      env,
      stdio: 'ignore',
    });
    expect(await exited(foreground), 'the foreground leaves once the log shows work began').toBe(0);
    await writeFile(release, 'go\n');
    expect(await wake).toContain('exit code 6');
    expect(Number(readFileSync(parentFile, 'utf8'))).not.toBe(foreground.pid);
    expect(
      await exited(
        spawn(process.execPath, [script, '--wait', onlyRecordPath(directory)], { stdio: 'ignore' }),
      ),
    ).toBe(6);
  } finally {
    closePipe(wakeFile);
    closePipe(release);
  }
});

// The race: the run ends while its thread's `--wait` watches it, in a turn that is still running.
test('the real script sends no wake for a run its busy thread heard through --wait', async () => {
  const directory = temporaryDirectory('notified-run-');
  const { wakeFile, env } = fakeT3(directory);
  const release = namedPipe(join(directory, 'release'));
  const command = heldCommand(directory, release, 4);
  try {
    const foreground = spawn(process.execPath, [script, '--began', 'began', '--', command], {
      cwd: directory,
      env,
      stdio: 'ignore',
    });
    expect(await exited(foreground)).toBe(0);
    const wait = spawn(process.execPath, [script, '--wait', onlyRecordPath(directory)], {
      env,
      stdio: 'ignore',
    });
    await writeFile(release, 'go\n');
    expect(await exited(wait)).toBe(4);
  } finally {
    closePipe(release);
  }
  const recordPath = onlyRecordPath(directory);
  expect(await settleAsIdle(recordPath), 'the run --wait reported counts as heard').toEqual([]);
  expect(readRecord(recordPath).wake).toBe('heard');
  expect(existsSync(wakeFile)).toBe(false);
});

test('a wait on a run whose supervisor died fails instead of waiting on', async () => {
  const directory = temporaryDirectory('notified-run-');
  const finished = spawn('true', []);
  await exited(finished);
  const record = runRecord(directory, directory, { outcome: null, supervisorPid: finished.pid ?? null });
  saveRecord(record);
  const wait = spawn(process.execPath, [script, '--wait', record.recordPath], { stdio: 'ignore' });
  expect(await exited(wait)).toBe(1);
});
