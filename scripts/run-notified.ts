import { spawn, spawnSync } from 'node:child_process';
import {
  appendFileSync,
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { z } from 'zod';
import {
  exitCodeOf,
  isAlive,
  markHeard,
  parseRunArguments,
  readRecord,
  resendUnheardRuns,
  saveRecord,
  sendWake,
  settleWake,
  threadBusy,
  threadProblem,
  unheardDirectory,
  type RunOptions,
  type RunRecord,
} from '../lib/testing/notified-run';

// Runs a long command detached and wakes the thread that started it when it
// ends (lib/testing/notified-run.ts). The foreground part stays until the log
// shows the command began work, or the command ended, so a refusal is reported
// as a refusal. An outcome the foreground reports counts as heard.
// A transient user service puts the supervisor outside the harness's systemd
// scope. The fallback launcher exits at once so the detached supervisor also
// escapes a harness that stops process groups and walks its process tree.

const LAUNCH_FLAG = '--launch';
const WAIT_FLAG = '--wait';
const SUPERVISE_FLAG = '--supervise';
const SYSTEMD_SUPERVISE_FLAG = '--systemd-supervise';
/** Bounded below a tool call's own limit, so the caller always gets this script's report. */
const BEGIN_WAIT_MILLISECONDS = 300_000;
const END_WAIT_MILLISECONDS = 540_000;
const POLL_MILLISECONDS = 500;
/** Foreground exit code: the run goes on, without the fact this call waited for. */
const NOT_PROVEN_EXIT_CODE = 75;
const REFUSED_EXIT_CODE = 2;
const SPAWN_FAILED_EXIT_CODE = 127;
const LOG_TAIL_LINES = 20;

const waitFor = (milliseconds: number): Promise<void> =>
  new Promise((resume) => setTimeout(resume, milliseconds));

function logTail(path: string): string {
  return readFileSync(path, 'utf8').trimEnd().split('\n').slice(-LOG_TAIL_LINES).join('\n');
}

async function supervise(recordPath: string): Promise<void> {
  const started = readRecord(recordPath);
  saveRecord({ ...started, supervisorPid: process.pid });
  const log = openSync(started.log, 'a');
  const [program = '', ...programArguments] = started.command;
  const child = spawn(program, programArguments, { stdio: ['ignore', log, log] });
  closeSync(log);
  const forwards = (['SIGTERM', 'SIGINT', 'SIGHUP'] as const).map((signal) => {
    const forward = () => child.kill(signal);
    process.on(signal, forward);
    return { signal, forward };
  });
  const exit = await new Promise<{ code: number; signal: string | null }>((settle) => {
    child.once('error', (error) => {
      appendFileSync(started.log, `[run-notified] the command did not start: ${error.message}\n`);
      settle({ code: SPAWN_FAILED_EXIT_CODE, signal: null });
    });
    child.once('exit', (code, signal) => settle({ code: exitCodeOf(code, signal), signal }));
  });
  // The command ended, so a signal ends the supervisor itself; a resend carries its wake.
  for (const { signal, forward } of forwards) process.off(signal, forward);
  saveRecord({
    ...readRecord(recordPath),
    outcome: { exitCode: exit.code, signal: exit.signal, endedAt: new Date().toISOString() },
  });
  await settleWake(recordPath, {
    send: sendWake,
    threadBusy,
    supervisorAlive: isAlive,
    wait: waitFor,
    now: Date.now,
  });
}

function refuse(reason: string): never {
  console.error(`[run-notified] refused: ${reason}`);
  process.exit(REFUSED_EXIT_CODE);
}

function createRun(options: RunOptions): RunRecord {
  const id = `${new Date().toISOString().replaceAll(/[:.]/g, '-')}-${process.pid}`;
  const directory = resolve('.agent-logs', 'notified-runs', id);
  mkdirSync(directory, { recursive: true });
  return {
    command: [...options.command],
    thread: options.thread,
    log: join(directory, 'output.log'),
    recordPath: join(directory, 'run.json'),
    unheardPath: join(unheardDirectory(), `${id}.json`),
    startedAt: new Date().toISOString(),
    supervisorPid: null,
    outcome: null,
    wake: 'pending',
    wakeError: null,
  };
}

/** Reports the outcome to the caller. When the caller is the run's own thread, it heard the run, so no wake follows. */
function reportEnded(record: RunRecord, exitCode: number): never {
  console.log(logTail(record.log));
  console.log(`[run-notified] ended with exit code ${exitCode}. Whole log: ${record.log}`);
  markHeard(record, process.env.T3CODE_THREAD_ID);
  process.exit(exitCode);
}

/**
 * Stays until the run ended, its supervisor died, or the limit passed. With `began`
 * it also returns once the log proves the command began work.
 */
async function watchRun(recordPath: string, limit: number, began: string | null): Promise<never> {
  const deadline = Date.now() + limit;
  const waitCommand = `bun "${import.meta.path}" ${WAIT_FLAG} "${recordPath}"`;
  for (;;) {
    const current = readRecord(recordPath);
    if (current.outcome) reportEnded(current, current.outcome.exitCode);
    if (current.supervisorPid !== null && !isAlive(current.supervisorPid)) {
      // It writes the outcome before it exits, so only a read after its death can trust a missing one.
      const last = readRecord(recordPath);
      if (last.outcome) reportEnded(last, last.outcome.exitCode);
      console.error(`[run-notified] the supervisor died before the command ended. Log: ${last.log}`);
      process.exit(1);
    }
    if (began !== null && readFileSync(current.log, 'utf8').includes(began)) {
      console.log(`[run-notified] began work: the log shows "${began}".`);
      console.log(
        `[run-notified] When it ends, thread ${current.thread} gets the exit code once its turn ended, unless that thread heard it through --wait.`,
      );
      console.log(`[run-notified] Log: ${current.log}\n[run-notified] To wait in this turn: ${waitCommand}`);
      process.exit(0);
    }
    if (Date.now() > deadline) {
      console.error(
        began === null
          ? '[run-notified] still running.'
          : `[run-notified] NOT PROVEN RUNNING: the log never showed "${began}".`,
      );
      console.error(`${logTail(current.log)}\n[run-notified] Log: ${current.log}`);
      console.error(`[run-notified] Its wake still fires. To wait in this turn: ${waitCommand}`);
      process.exit(NOT_PROVEN_EXIT_CODE);
    }
    await waitFor(POLL_MILLISECONDS);
  }
}

async function start(argumentList: readonly string[]): Promise<void> {
  const parsed = parseRunArguments(argumentList, process.env.T3CODE_THREAD_ID);
  if (parsed.kind === 'refused') refuse(parsed.reason);
  const problem = threadProblem(parsed.options.thread);
  if (problem !== null)
    refuse(`Thread ${parsed.options.thread} cannot be woken, so no run starts: ${problem}`);
  for (const line of resendUnheardRuns(unheardDirectory(), sendWake)) console.error(`[run-notified] ${line}`);

  const record = createRun(parsed.options);
  saveRecord(record);
  closeSync(openSync(record.log, 'a'));
  const unit = startSystemdSupervisor(record);
  if (unit !== null) {
    console.log(`[run-notified] launched supervisor in systemd user unit ${unit}.`);
  } else {
    const launcher = spawnSync(process.execPath, [import.meta.path, LAUNCH_FLAG, record.recordPath], {
      stdio: 'inherit',
    });
    if (launcher.status !== 0) refuse(`The supervisor did not start: launcher exit ${launcher.status}.`);
    console.log('[run-notified] launched supervisor with the detached launcher.');
  }
  await watchRun(record.recordPath, BEGIN_WAIT_MILLISECONDS, parsed.options.began);
}

function startSystemdSupervisor(record: RunRecord): string | null {
  if (process.platform !== 'linux') return null;
  const path = join(dirname(record.recordPath), 'environment');
  let descriptor: number | undefined;
  try {
    descriptor = openSync(path, 'wx+', 0o600);
    // Unlink before writing any values. The service opens this descriptor as stdin before exec.
    unlinkSync(path);
    writeFileSync(descriptor, JSON.stringify(Object.entries(process.env)));
    return startSystemdUnit(record, `/proc/${process.pid}/fd/${descriptor}`);
  } catch {
    // -- If preparation fails, the caller can start the supervisor with the detached launcher.
    return null;
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }
}

function startSystemdUnit(record: RunRecord, inputPath: string): string | null {
  const unit = `run-notified-${basename(dirname(record.recordPath))}.service`;
  // ExecStart expands dollar signs in arguments. Use literal paths on all systemd versions.
  const literalPath = (path: string) => path.replaceAll('$', () => '$$');
  const result = spawnSync(
    'systemd-run',
    [
      '--user',
      '--collect',
      '--quiet',
      // Wait for exec, so a failed start falls back and a command's exit does not.
      '--service-type=exec',
      `--unit=${unit}`,
      '--same-dir',
      `--property=UMask=0${process.umask().toString(8)}`,
      // The supervisor forwards SIGTERM to its child when the unit stops.
      '--property=KillMode=mixed',
      `--property=StandardInput=file:${inputPath}`,
      `--property=StandardOutput=append:${record.log}`,
      '--property=StandardError=inherit',
      '--',
      process.execPath,
      literalPath(import.meta.path),
      SYSTEMD_SUPERVISE_FLAG,
      literalPath(record.recordPath),
    ],
    { stdio: 'ignore' },
  );
  return result.status === 0 ? unit : null;
}

function restoreEnvironmentFromStdin(): void {
  const environment = z.array(z.tuple([z.string(), z.string()])).parse(JSON.parse(readFileSync(0, 'utf8')));
  closeSync(0);
  for (const name of Object.keys(process.env)) delete process.env[name];
  for (const [name, value] of environment) process.env[name] = value;
}

function launch(path: string): void {
  const log = openSync(readRecord(path).log, 'a');
  spawn(process.execPath, [import.meta.path, SUPERVISE_FLAG, path], {
    detached: true,
    stdio: ['ignore', log, log],
  }).unref();
  closeSync(log);
}

const [mode, recordPath] = process.argv.slice(2);
if (mode === LAUNCH_FLAG) launch(z.string().parse(recordPath));
else if (mode === SUPERVISE_FLAG) await supervise(z.string().parse(recordPath));
else if (mode === SYSTEMD_SUPERVISE_FLAG) {
  restoreEnvironmentFromStdin();
  await supervise(z.string().parse(recordPath));
} else if (mode === WAIT_FLAG) await watchRun(z.string().parse(recordPath), END_WAIT_MILLISECONDS, null);
else await start(process.argv.slice(2));
