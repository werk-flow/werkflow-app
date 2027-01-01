import { spawn, type ChildProcess, type IOType } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { errorCode } from '../runner/error-code';
import { heavySlotDirectory, heavySlotGroups } from '../runner/machine-room';
import { HEAVY_SLOT_VARIABLE } from '../runner/unit-run-weight';
import { programName } from '../runner/unclosed-run-report';

/** Why a cancelled session stops its operation: Ctrl+C, a closed terminal or a terminating host, never a test. */
export const SESSION_CANCELLED_MESSAGE = 'The test session was cancelled.';

const SESSION_PROCESS_GROUP = 'WERKFLOW_SESSION_PROCESS_GROUP';

function abortReason(signal: AbortSignal): Error {
  return signal.reason instanceof Error ? signal.reason : new Error(SESSION_CANCELLED_MESSAGE);
}

/** Whether any process of the group still exists; a killed one counts until it has been reaped. */
export function groupExists(groupId: number): boolean {
  try {
    process.kill(-groupId, 0);
    return true;
  } catch (error) {
    // -- EPERM conservatively treats the group as alive and keeps teardown waiting; other errors propagate.
    if (errorCode(error) === 'ESRCH') return false;
    // macOS reports EPERM for a group containing only unreaped zombies.
    // A permission denial still means the group exists; keep waiting for reaping.
    if (errorCode(error) === 'EPERM') return true;
    throw error;
  }
}

/**
 * The group outlives an exited launcher while a descendant holds its output
 * open, so it is signalled regardless. SIGKILL returns before the processes
 * are gone, so cancellation waits, bounded, until none of the group remains.
 */
async function terminateTree(child: ChildProcess): Promise<void> {
  if (!child.pid) return;
  const groupId = child.pid;
  try {
    // check:changed's large unit step may own a Boat machine. Interrupt the whole group
    // so the verifier behind the package script can delete it before forced teardown.
    if (child.spawnargs[1] === 'run' && child.spawnargs[2] === 'test:verify') {
      process.kill(-groupId, 'SIGINT');
      if (await groupGone(groupId, 30_000)) return;
    }
    process.kill(-groupId, 'SIGKILL');
  } catch (error) {
    // -- ESRCH confirms the group is already gone; all other signal errors propagate.
    if (errorCode(error) === 'ESRCH') return;
    throw error;
  }
  // A member nobody reaps stays visible after it stopped; the cancellation itself stays the outcome.
  if (!(await groupGone(groupId)))
    console.warn(`[werkflow-test] Process group ${groupId} is still listed 5 s after SIGKILL.`);
}

/** Resolves once no process of the group is left, or with false after `withinMs`. */
export async function groupGone(groupId: number, withinMs = 5_000): Promise<boolean> {
  const deadline = Date.now() + withinMs;
  while (groupExists(groupId)) {
    if (Date.now() > deadline) return false;
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 20));
  }
  return true;
}

/**
 * Records a command in this process's heavy slot. A command sharing the terminal group records only its pid.
 * SIGKILL ends this process without its cleanup; the slot's holder then ends the commands it recorded.
 */
function recordInHeavySlot(child: ChildProcess, target: 'group' | 'process'): () => void {
  const slot = process.env[HEAVY_SLOT_VARIABLE];
  const id = child.pid;
  if (!slot || id === undefined) return () => undefined;
  const pipe = child.stdio[3];
  const gate = pipe && 'end' in pipe ? pipe : undefined;
  const groups = heavySlotGroups(heavySlotDirectory(process.env), slot);
  const record = join(groups, target === 'group' ? String(id) : `pid-${id}`);
  try {
    mkdirSync(groups, { recursive: true });
    writeFileSync(record, `${process.pid}\n`);
  } catch (error) {
    if (gate) {
      gate.end();
      throw error;
    }
    // -- The command already runs. Without a record it only misses the cleanup after a SIGKILL.
    console.warn(`[werkflow-test] Could not record ${target} ${id} in its heavy slot:`, error);
    return () => undefined;
  }
  gate?.end('start\n');
  return () => rmSync(record, { force: true });
}

/** Each command leads its own process group, so cancellation stops the whole tree it started. */
export async function runSessionCommand(
  command: readonly string[],
  options: {
    signal: AbortSignal;
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    /** A launcher waits for its slot record before exec. Only bun test shares the foreground group. */
    processGroup?: 'inherit-if-contained' | 'contain-subcommands' | 'record-group' | 'record-process';
    stdio?: 'inherit' | 'ignore';
    /** Called with the command's pid as soon as it runs. */
    onStarted?: (pid: number) => void;
    onStdout?: (chunk: Buffer) => void;
    onStderr?: (chunk: Buffer) => void;
  },
): Promise<number> {
  if (options.signal.aborted) throw abortReason(options.signal);
  const [executable, ...args] = command;
  if (!executable) throw new Error('A test session command requires an executable.');
  const env = options.env ?? process.env;
  const foreground = options.processGroup === 'record-process';
  const ownsGroup =
    !foreground && (options.processGroup !== 'inherit-if-contained' || env[SESSION_PROCESS_GROUP] !== '1');
  // If the launcher dies before writing the record, fd 3 closes and the shell exits without
  // starting the command. exec keeps the recorded pid and the original standard streams.
  const gate = process.env[HEAVY_SLOT_VARIABLE] && (foreground || options.processGroup === 'record-group');
  const stdio: IOType[] =
    options.onStdout || options.onStderr
      ? ['ignore', 'pipe', 'pipe']
      : Array<IOType>(3).fill(options.stdio ?? 'inherit');
  if (gate) stdio.push('pipe');
  const child = spawn(
    gate ? 'sh' : executable,
    gate ? ['-c', 'read -r start <&3 || exit 1; exec "$@" 3<&-', 'slot', ...command] : args,
    {
      cwd: options.cwd,
      env: options.processGroup === 'contain-subcommands' ? { ...env, [SESSION_PROCESS_GROUP]: '1' } : env,
      stdio,
      detached: ownsGroup,
    },
  );
  const forget =
    ownsGroup || foreground ? recordInHeavySlot(child, foreground ? 'process' : 'group') : undefined;
  if (options.onStdout) child.stdout?.on('data', options.onStdout);
  else child.stdout?.resume();
  if (options.onStderr) child.stderr?.on('data', options.onStderr);
  else child.stderr?.resume();
  let termination: Promise<void> | undefined;
  const endGroup = (): void => {
    termination ??= terminateTree(child);
    void termination.catch(() => {
      // eslint-disable-next-line no-restricted-syntax -- The awaiting caller receives this same termination rejection.
      return;
    });
  };
  const onAbort = (): void => {
    // A child sharing our group must be stopped individually.
    if (ownsGroup) endGroup();
    else child.kill('SIGKILL');
  };
  options.signal.addEventListener('abort', onAbort, { once: true });
  if (options.signal.aborted) onAbort();
  // After the abort listener and before the cleanup: if it throws, the signal and the slot record still stop the child.
  if (child.pid !== undefined) options.onStarted?.(child.pid);
  try {
    const code = await new Promise<number>((resolveExit, reject) => {
      child.once('error', reject);
      // A launcher killed alone, by the kernel out of memory for example, leaves its children running.
      // They may hold its output open, and `close` waits for that.
      child.once('exit', (_exitCode, killedBy) => {
        if (killedBy && ownsGroup) endGroup();
      });
      child.once('close', (exitCode, killedBy) => {
        // Without this line, a command that the kernel killed looks like one that found a problem.
        if (killedBy && !options.signal.aborted) {
          const line = `[werkflow-test] ${programName(command.join(' '))} was ended by ${killedBy} and reported no result.\n`;
          if (options.onStderr) options.onStderr(Buffer.from(line));
          else process.stderr.write(line);
        }
        resolveExit(exitCode ?? 1);
      });
    });
    if (termination) await termination;
    if (options.signal.aborted) throw abortReason(options.signal);
    return code;
  } finally {
    options.signal.removeEventListener('abort', onAbort);
    forget?.();
  }
}

/** Ctrl+C, a closed terminal and a terminating host; each command leads its own group, so none reaches it directly. */
const CANCELLING_SIGNALS = ['SIGINT', 'SIGHUP', 'SIGTERM'] as const;

/**
 * Ctrl+C, a closed terminal, a terminating host and the caller's signal cancel the operation.
 * Operations must pass the signal to subprocesses and check it before each step.
 */
export async function withTestSession<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  options: { signal?: AbortSignal } = {},
): Promise<T> {
  const controller = new AbortController();
  const abort = (): void => {
    controller.abort(new Error(SESSION_CANCELLED_MESSAGE));
  };
  const forwardAbort = (): void => {
    controller.abort(options.signal?.reason);
  };
  // Keep absorbing signals while the first cancellation drains the session.
  for (const name of CANCELLING_SIGNALS) process.on(name, abort);
  options.signal?.addEventListener('abort', forwardAbort, { once: true });
  if (options.signal?.aborted) forwardAbort();
  try {
    if (controller.signal.aborted) throw abortReason(controller.signal);
    const result = await operation(controller.signal);
    if (controller.signal.aborted) throw abortReason(controller.signal);
    return result;
  } finally {
    for (const name of CANCELLING_SIGNALS) process.removeListener(name, abort);
    options.signal?.removeEventListener('abort', forwardAbort);
  }
}
