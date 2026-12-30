import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { totalmem } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { groupGone, runSessionCommand, withTestSession } from '../local-stack/test-session';
import { diskAdmission, SLOT_TAKEN } from './disk-room';
import { errorCode } from './error-code';
import {
  admission,
  heavyStarts,
  heavySlotDirectory,
  heavySlotGroups,
  processTable,
  readMachine,
  readMachineRoom,
  runningHeavyCommands,
  START_COST,
  typeCheckRefusal,
  UNIT_PHASE_COST,
  UNIT_PHASE_MARK,
  watchScript,
  type Admission,
  type HeavyCommand,
  type RoomReading,
} from './machine-room';
import { HEAVY_SLOT_VARIABLE } from './unit-run-weight';

// One shared machine runs many worktrees' agents at once. `check:changed`,
// `test:verify` and the local test server's build each run their own tsc,
// Next build or browsers, and six at once exhausted memory (2026-10-29: load
// 82 on 14 cores). Each takes one of the machine's heavy slots first and
// waits for a free one. A slot is a kernel `flock` on a file, held by a small
// holder process that watches its owner: the slot frees on release, and within
// a second of the owner's exit, also when it is killed. The commands of a killed
// process live on in groups of their own, so the holder ends them before
// the slot frees: on 2026-12-26 a tsc without its owner held 5.7 GB on the PC for
// 19 minutes, and the next command started beside it (werk-flow/werkflow-app#1681).
// The owner keeps its own signal handling and exit code.
//
// A free slot is not enough to start. The count below comes from total memory
// and never sees what the agents hold: on 2026-11-11 it allowed two heavy
// commands beside 18 agent processes. So each start also asks the machine's
// measured room (machine-room.ts), and the count is only the upper limit.

const GIB = 1024 ** 3;
// Measured on the 16 GB PC (werk-flow/werkflow-planning#294): the machine's own
// load, the shared stack (1.3 to 2.1 GiB), the agent CLIs and the system, keeps
// about 6 GiB, and a heavy command peaks at START_COST.heavy. Three slots there
// filled swap and stalled the machine for 40 min.
const MACHINE_LOAD_BYTES = 6 * GIB;

/**
 * The most heavy slots a machine's memory holds, at least one. Where the load watch measures memory and
 * load, every start still asks for its whole cost, so the count leaves room for one whole command beside
 * others in their unit phase: one slot on the 16 GB PC and the 18 GB Mac, three on the 31 GiB VM. Without
 * either measurement every command counts whole: two on the VM.
 */
export function heavySlotCount(totalMemoryBytes: number, reading: RoomReading): number {
  const measured = 'room' in reading && reading.room.normalLoad !== null;
  const beside = totalMemoryBytes - MACHINE_LOAD_BYTES - START_COST.heavy;
  return Math.max(1, 1 + Math.floor(beside / (measured ? UNIT_PHASE_COST : START_COST.heavy)));
}

/**
 * How long a heavy command that just started keeps a further one waiting on a
 * watched machine. The room and the 15-minute load are measured before a start
 * shows in them: on 2026-12-04 the VM's load touched its normal line of 24 with
 * 22.8 GB available, four waiting check:changed runs took slots within 4 s on
 * that one reading, and the load reached 300 (werk-flow/werkflow-app#896). Two
 * minutes later the load already stood at 28.7, above the line.
 */
export const HEAVY_START_SPACING = 2 * 60_000;

/**
 * The slots a heavy command may try now, with the reason to print.
 * - A machine without the load watch offers every slot: the count is its only limit.
 * - A blocked machine, or one without room for a further command, offers none.
 * - A machine that runs its whole count offers none. The count falls when the watch stops, so a command
 *   may hold a slot above it.
 * - A further command waits until the newest running one is HEAVY_START_SPACING old.
 * - The only heavy command without measured room may take slot 0 alone. Two
 *   commands that start together then cannot both pass as "the only one".
 */
export function offeredHeavySlots(
  reading: RoomReading,
  heavy: readonly HeavyCommand[],
  count: number,
  sinceNewestStart = Number.POSITIVE_INFINITY,
): Admission & { readonly slots: readonly number[] } {
  const verdict = admission('heavy', reading, heavy);
  const every = Array.from({ length: count }, (_, slot) => slot);
  if (!verdict.admitted) return { ...verdict, slots: [] };
  if (heavy.length >= count)
    return {
      ...verdict,
      admitted: false,
      slots: [],
      reason: `every heavy slot of this machine is busy (${count}). ${verdict.reason}`,
    };
  if (!verdict.unwatched && heavy.length > 0 && sinceNewestStart < HEAVY_START_SPACING)
    return {
      admitted: false,
      measured: false,
      unwatched: false,
      slots: [],
      reason: `A heavy command started ${Math.round(sinceNewestStart / 1000)} s ago, and the machine's load and memory do not show it yet; a further one waits until it is ${HEAVY_START_SPACING / 60_000} minutes old.`,
    };
  return { ...verdict, slots: verdict.unwatched || verdict.measured ? every : [0] };
}

/**
 * Whether another running heavy command took its slot less than
 * HEAVY_START_SPACING before or after `slot`. Commands that measured the same
 * room before either took a slot see each other only now, and give their slot
 * back. Both directions count: a slot file is emptied before its owner's pid is
 * written, so a waiter can miss one taken just before its own, and the owner of
 * that one then sees the newer start when it checks after its write. A slot
 * missing from `starts` (the process table could not be read) counts as started
 * together: a check that cannot complete admits nothing.
 */
export function startedTogether(starts: ReadonlyMap<number, number>, slot: number): boolean {
  const own = starts.get(slot);
  if (own === undefined) return true;
  for (const [other, started] of starts)
    if (other !== slot && Math.abs(own - started) < HEAVY_START_SPACING) return true;
  return false;
}

const WAIT_MILLISECONDS = 5_000;

/** The process environment, or a test's stand-in. */
type Environment = Readonly<Record<string, string | undefined>>;
type HeavySlotSkip = 'ci' | 'nested' | 'no-flock' | undefined;
const FLOCK_MISSING =
  'Refused: flock is missing, so nothing would limit the heavy commands on this machine. Install it (macOS: `brew install flock`; Linux: the util-linux package) and run the command again.';
export type HeavySlot = HeldLock & {
  readonly slot: number;
  /** Tells the room that this command only runs unit tests, or one large step at a time, from now on (UNIT_PHASE_COST). */
  enterUnitPhase(): void;
};
/** A slot from the gate. `measured` is false when the machine has no measured room for the whole command. */
type AdmittedSlot = HeavySlot & { readonly measured: boolean };

export const hasFlock = (): boolean => spawnSync('flock', ['--version'], { stdio: 'ignore' }).status === 0;

/** Why this process runs without taking a slot, or undefined when it takes one. */
export function heavySlotSkip(
  environment: Environment,
  flockAvailable: () => boolean = hasFlock,
): HeavySlotSkip {
  if (environment.CI === 'true') return 'ci';
  if (environment[HEAVY_SLOT_VARIABLE]) return 'nested';
  return flockAvailable() ? undefined : 'no-flock';
}

/**
 * Why a whole-repository type check may not start on this machine, or undefined. CI and a command inside a
 * slot pass, as at the gate itself.
 */
export const typeCheckRefusedHere = (environment: Environment = process.env): string | undefined =>
  heavySlotSkip(environment) ? undefined : typeCheckRefusal(readMachineRoom(environment));

/** A kernel lock held for a process: `released` settles once it is free again. */
export type HeldLock = { release(): void; readonly released: Promise<void> };

/**
 * Holds the lock until its release (SIGTERM) or the end of the owner ($1). Then each command recorded
 * in the folder $2 gets SIGTERM, so that a `test:verify` can still delete its Boat machine, and SIGKILL after
 * 30 s, as terminateTree does (lib/testing/local-stack/test-session.ts). A pid- prefix marks a child
 * that shares its terminal group. Each record holds the starter's pid. A release spares commands whose starter lives.
 * The folder is emptied first: a record from before a restart may name another process's group by now. A
 * holder that cannot empty it takes no lock.
 * It is silent once it holds the lock: the shell would report each `sleep` that a release ends.
 */
const HOLD_LOCK = String.raw`[ -z "$2" ] || rm -rf -- "$2" || exit 1
released=
trap 'released=1' TERM
echo held
exec 2>/dev/null
while [ -z "$released" ] && kill -0 "$1"; do sleep 1; done
[ -n "$2" ] || exit 0
signal_groups() {
  found=1
  for record in "$2"/*; do
    id=${'$'}{record##*/}
    case "$id" in pid-*) id=${'$'}{id#pid-}; prefix= ;; *) prefix=- ;; esac
    case "$id" in ''|0*|*[!0-9]*) continue ;; esac
    if [ -n "$released" ]; then
      read -r starter <"$record" || continue
      if kill -0 "$starter"; then continue; fi
    fi
    if kill -s "$1" -- "$prefix$id"; then found=0; else rm -f "$record"; fi
  done
  return $found
}
signal_groups TERM "$2"
waited=0
while signal_groups 0 "$2"; do
  if [ "$waited" -ge 30 ]; then signal_groups KILL "$2"; fi
  waited=$((waited + 1))
  sleep 1
done`;

/**
 * Takes the kernel lock on `file` for the process `owner` unless another
 * process holds it. Resolves with the held lock, or null when it is taken.
 * The lock frees on release and within a second of the owner's exit, also when
 * the owner is killed, so no holder is ever stale. The process groups recorded
 * in the folder `groups` whose starter was killed end before the lock frees.
 */
export function tryFlock(file: string, owner: number, groups = ''): Promise<HeldLock | null> {
  mkdirSync(dirname(file), { recursive: true });
  const holder = spawn(
    'flock',
    [
      '--nonblock',
      '--conflict-exit-code',
      String(SLOT_TAKEN),
      file,
      'sh',
      '-c',
      HOLD_LOCK,
      'heavy-slot',
      String(owner),
      groups,
    ],
    // Its own process group: flock's shell inherits the lock, so a release ends the whole group.
    { stdio: ['ignore', 'pipe', 'inherit'], detached: true },
  );
  const exited = new Promise<number | null>((resolveExit) => holder.once('exit', resolveExit));
  return new Promise((resolveLock, reject) => {
    holder.once('error', reject);
    void exited.then((code) => {
      if (code === SLOT_TAKEN) resolveLock(null);
      else reject(new Error(`flock on ${file} exited ${code} before it held the lock.`));
    });
    holder.stdout.once('data', () => {
      // The holder outlives no owner and keeps no owner alive.
      holder.stdout.destroy();
      holder.unref();
      const release = (): void => {
        if (holder.pid === undefined) return;
        try {
          process.kill(-holder.pid, 'SIGTERM');
        } catch (error) {
          // ESRCH: the holder already ended with its owner.
          if (errorCode(error) !== 'ESRCH') throw error;
        }
      };
      // flock's shell and its `sleep` hold the lock too, and can outlive flock's exit by a moment
      // under load: the lock is free only once the whole group is gone. It can end recorded groups for 30 s.
      const groupId = holder.pid;
      const released = exited.then(async () => {
        if (groupId !== undefined) await groupGone(groupId, 40_000);
      });
      resolveLock({ release, released });
    });
  });
}

/**
 * Takes `slot` for the process `owner` unless another process holds it.
 * Resolves with the held slot, or null when it is taken. While it is held, the
 * slot file names the owner's pid, so the room counts what its process tree
 * has not used yet (runningHeavyCommands).
 */
export async function tryHeavySlot(
  directory: string,
  slot: number,
  owner: number,
): Promise<HeavySlot | null> {
  const slotFile = join(directory, `slot-${slot}`);
  const held = await tryFlock(slotFile, owner, heavySlotGroups(directory, String(slot)));
  if (!held) return null;
  writeFileSync(slotFile, `${owner}\n`);
  return {
    slot,
    released: held.released,
    enterUnitPhase: () => {
      // Appended, so a reader never misses the owner's pid. The file's time stays the slot's start.
      const { atime, mtime } = statSync(slotFile);
      appendFileSync(slotFile, `${UNIT_PHASE_MARK}\n`);
      utimesSync(slotFile, atime, mtime);
    },
    release: () => {
      // Cleared while the lock is still held, so the next holder's pid is never erased.
      writeFileSync(slotFile, '');
      held.release();
    },
  };
}

const TICKET_NAME = /^([1-9]\d*)-([1-9]\d*)-[a-f0-9-]+$/;

async function registerWaiter(directory: string, suffix: string, signal?: AbortSignal): Promise<string> {
  // The registration command releases its lock when it exits, even if its parent is killed.
  let output = '';
  let errors = '';
  const code = await runSessionCommand(
    [
      'flock',
      join(directory, '..', 'queue-register'),
      'sh',
      '-ec',
      `sequence=0
      for path in "$1"/*; do
        name=\${path##*/}
        order=\${name%%-*}
        case "$order" in ''|0*|*[!0-9]*) continue ;; esac
        if [ "$order" -gt "$sequence" ]; then sequence=$order; fi
      done
      ticket=$((sequence + 1))$2
      set -C
      : > "$1/$ticket"
      printf '%s\\n' "$ticket"`,
      'queue-register',
      directory,
      suffix,
    ],
    {
      signal: signal ?? new AbortController().signal,
      onStdout: (chunk) => {
        output += chunk.toString();
      },
      onStderr: (chunk) => {
        errors += chunk.toString();
      },
    },
  ).finally(() => signal?.throwIfAborted());
  const ticket = output.trim();
  if (code !== 0 || !TICKET_NAME.test(ticket) || !ticket.endsWith(suffix))
    throw new Error(`Could not register heavy slot waiter (exit ${code}). ${errors.trim()}`);
  return ticket;
}

function liveWaiter(pid: number, state: string | undefined): boolean {
  if (state !== undefined) return !state.startsWith('Z');
  // If ps missed the process or could not run, only a confirmed absence makes it stale.
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (errorCode(error) === 'ESRCH') return false;
    // -- EPERM confirms the PID exists even if this user cannot signal it.
    if (errorCode(error) === 'EPERM') return true;
    throw error;
  }
}

function queuePosition(directory: string, ticket: string): number {
  const names = readdirSync(directory).filter((name) => name !== ticket);
  if (!names.length) return 0;
  const position = Number(ticket.split('-', 1)[0]);
  const states = new Map((processTable() ?? []).map(({ pid, state }) => [pid, state]));
  let ahead = 0;
  for (const name of names) {
    const [, sequence, pidText] = TICKET_NAME.exec(name) ?? [];
    if (sequence === undefined || pidText === undefined) continue;
    const pid = Number(pidText);
    if (!liveWaiter(pid, states.get(pid))) rmSync(join(directory, name), { force: true });
    else if (Number(sequence) < position) ahead += 1;
  }
  return ahead;
}

function waitForSlotPoll(signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted();
  return new Promise((resume) => {
    const stop = (): void => {
      clearTimeout(timer);
      resume();
    };
    const timer = setTimeout(
      () => {
        signal?.removeEventListener('abort', stop);
        resume();
      },
      WAIT_MILLISECONDS + Math.random() * 2_000,
    );
    signal?.addEventListener('abort', stop, { once: true });
  });
}

function activateSlot(held: HeavySlot, offer: Admission, label: string, waited: boolean): AdmittedSlot {
  process.env[HEAVY_SLOT_VARIABLE] = String(held.slot);
  if (waited) console.info(`[heavy-slot] ${label} took heavy slot ${held.slot}.`);
  if (!offer.unwatched && !offer.measured) console.info(`[heavy-slot] ${label}: ${offer.reason}`);
  return {
    ...held,
    measured: offer.measured,
    release: () => {
      delete process.env[HEAVY_SLOT_VARIABLE];
      held.release();
    },
  };
}

async function waitForHeavySlot(
  label: string,
  directory: string,
  position: () => number,
  signal?: AbortSignal,
): Promise<AdmittedSlot> {
  let explainedWait = false;
  let lastAhead = 0;
  let warned = false;
  for (;;) {
    signal?.throwIfAborted();
    const ahead = position();
    if (ahead > 0) {
      if (ahead !== lastAhead) {
        console.info(`[heavy-slot] ${label} waits: ${ahead} ${ahead === 1 ? 'waiter' : 'waiters'} ahead.`);
      }
      lastAhead = ahead;
      await waitForSlotPoll(signal);
      continue;
    }
    const { reading, processes } = readMachine();
    const watched = 'room' in reading;
    const count = heavySlotCount(totalmem(), reading);
    // An unwatched reading names no processes, and the running commands still count against its limit.
    const table = watched ? processes : processTable();
    // An overload can stop the watch and ps together. Then nothing counts them, so nothing starts.
    if (!table) {
      if (!explainedWait) console.info(`[heavy-slot] ${label} waits: ps gave no answer.`);
      explainedWait = true;
      await waitForSlotPoll(signal);
      continue;
    }
    // A slot file that names this process is a killed owner's, whose pid came back.
    const others = table.filter(({ pid }) => pid !== process.pid);
    const heavy = runningHeavyCommands(directory, others);
    // No running heavy command: Math.max of nothing is -Infinity, so the newest start is infinitely old.
    const newest = watched ? Math.max(...heavyStarts(directory, others).values()) : Number.NEGATIVE_INFINITY;
    const offer = offeredHeavySlots(reading, heavy, count, Date.now() - newest);
    if (offer.unwatched && !warned) {
      warned = true;
      console.warn(
        `[heavy-slot] ${offer.reason} Until then ${label} is limited only by this machine's ${count} heavy slots.`,
      );
    }
    let diskWait: string | undefined;
    for (const slot of offer.slots) {
      const held = await tryHeavySlot(directory, slot, process.pid);
      if (held && signal?.aborted) {
        held.release();
        await held.released;
        signal.throwIfAborted();
      }
      if (held && !offer.unwatched && startedTogether(heavyStarts(directory, processTable() ?? []), slot)) {
        held.release();
        await held.released;
        console.info(
          `[heavy-slot] ${label} gave heavy slot ${slot} back: another heavy command took one at the same moment.`,
        );
        break;
      }
      if (held) {
        const disk = diskAdmission(offer, 'heavy', watchScript(process.env), directory, `slot-${slot}`);
        if (!disk.admitted) {
          held.release();
          await held.released;
          diskWait = disk.reason;
          break;
        }
        return activateSlot(held, offer, label, explainedWait || lastAhead > 0);
      }
    }
    if (!explainedWait) {
      explainedWait = true;
      const why =
        offer.slots.length > 0
          ? `every heavy slot it may take is busy (${directory}). ${offer.reason}`
          : offer.reason;
      console.info(`[heavy-slot] ${label} waits: ${diskWait ?? why}`);
    }
    await waitForSlotPoll(signal);
  }
}

/**
 * Takes a place in the machine-wide queue, then waits for room and a free
 * heavy slot. CI and commands already inside a slot skip the queue.
 */
export async function acquireHeavySlot(label: string, signal?: AbortSignal): Promise<AdmittedSlot | null> {
  const skip = heavySlotSkip(process.env);
  if (skip === 'no-flock') throw new Error(FLOCK_MISSING);
  if (skip) return null;
  signal?.throwIfAborted();
  const directory = heavySlotDirectory(process.env);
  return withQueueTicket(resolve(directory, 'queue'), signal, (position) =>
    waitForHeavySlot(label, directory, position, signal),
  );
}

/** Hold a place in a workstation queue for the duration of work. Position counts live waiters ahead. */
export async function withQueueTicket<T>(
  queueDirectory: string,
  signal: AbortSignal | undefined,
  work: (position: () => number) => Promise<T>,
): Promise<T> {
  mkdirSync(queueDirectory, { recursive: true });
  const suffix = `-${process.pid}-${randomUUID()}`;
  const leave = (): void => {
    // Cancellation can stop registration after it creates the ticket but before it prints the name.
    const ticket = readdirSync(queueDirectory).find((name) => name.endsWith(suffix));
    if (ticket) rmSync(join(queueDirectory, ticket), { force: true });
  };
  process.once('exit', leave);
  try {
    const ticket = await registerWaiter(queueDirectory, suffix, signal);
    return await work(() => queuePosition(queueDirectory, ticket));
  } finally {
    process.removeListener('exit', leave);
    leave();
  }
}

/**
 * Runs commands inside one heavy slot when `heavy` holds, `lanes` of them at a time in their order,
 * and resolves with the first failed exit code in that order, or 0. Every command runs, so
 * a failed one hides no later output. Each command leads its own process group:
 * Ctrl+C, a closed terminal or SIGTERM stop its whole tree before the slot
 * frees (lib/testing/local-stack/test-session.ts). `scripts/heavy.ts` and
 * `scripts/lint.ts` use it.
 */
export function runInHeavySlot(
  commands: readonly (readonly string[])[],
  heavy = true,
  lanes = 1,
): Promise<number> {
  return withTestSession(async (signal) => {
    const label = commands.map((command) => command.join(' ')).join(' && ');
    const slot = heavy ? await acquireHeavySlot(label.slice(0, 80), signal) : null;
    try {
      // A command that never ran counts as failed.
      const exitCodes = commands.map(() => 1);
      const waiting = commands.entries();
      const lane = async (): Promise<void> => {
        for (const [index, command] of waiting)
          exitCodes[index] = await runSessionCommand(command, {
            signal,
            stdio: 'inherit',
            processGroup: 'inherit-if-contained',
          });
      };
      // A command that cannot start ends its lane. The slot stays held until the other lanes are done too.
      const ended = await Promise.allSettled(Array.from({ length: lanes }, lane));
      const failed = ended.find((result) => result.status === 'rejected');
      if (failed) throw failed.reason;
      return exitCodes.find((code) => code !== 0) ?? 0;
    } finally {
      slot?.release();
    }
  });
}
