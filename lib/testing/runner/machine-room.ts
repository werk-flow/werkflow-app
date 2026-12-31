import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { cpus, homedir, loadavg } from 'node:os';
import { join } from 'node:path';
import { errorCode } from './error-code';

// Admission by measured memory, and for a thread or a further heavy command also by load (owner decision 19,
// werk-flow/werkflow-planning#294).
// No fixed number of threads or commands guards a workstation. Each start asks
// how much memory the machine can still hand over and is refused or delayed
// when its cost does not fit. On 2026-11-11 the PC reached load 68 because no
// start path looked: the heavy slots counted from total memory and never saw
// the 4.4 GiB that 18 agent processes held.
//
// Two owners, no copied threshold. The load watch (`ops/workstation-load.py
// --room` in werk-flow/werkflow-planning) owns the machine's state: what is
// available, the floor that must stay available, and whether the machine takes
// no start at all, and its normal load line. This module owns what a start
// costs. The alert reads the same watch, so the alert and these gates cannot
// disagree.
//
// Only Node built-ins: scripts/setup-worktree.ts imports this before the install.

const GIB = 1024 ** 3;

/**
 * What a start may take from the machine, in bytes.
 * - heavy: the peak of one `check:changed`, its whole process tree, measured on the VM on
 *   2026-12-10 (werk-flow/werkflow-planning#828): 8.6 GiB, while tsc (4.7), the unit tests (2.0),
 *   eslint and knip (1.9) ran at once. A whole-repository `typecheck` peaked at 4.7. Rounded up
 *   for a lint over a larger diff. The earlier 4 GiB counted one tool, so four check:changed runs
 *   took the VM to load 180 (werk-flow/werkflow-app#896). Measured again on 2026-12-23: 7.0 to
 *   9.4 GiB, and the floor holds what a run takes above its 9.
 * - setup: `bun install --frozen-lockfile` in a new worktree, measured on the PC: 19 MB resident
 *   with a warm package cache (0.2 s), 89 MB with an empty one (36 s). So a setup waits for a
 *   blocked machine or one at its floor, hardly ever for memory of its own.
 * - thread: one agent process with its MCP helpers. 18 on the PC held 4.4 GiB;
 *   8 `claude` processes on the Mac held 187 to 353 MB each.
 * - device: booting an iOS Simulator or Android Emulator and opening the web app in it. On the
 *   18 GB Mac on 2026-11-13 (werk-flow/werkflow-app#418) a boot and a sign-in took available
 *   memory from 3.1 to 2.4 GB and swap from 5.0 to 7.9 GB, and the load to 122.
 */
export const START_COST = { heavy: 9 * GIB, setup: 0.1 * GIB, thread: 0.5 * GIB, device: 3.5 * GIB } as const;
/**
 * What a command that only runs unit tests, or one large step at a time, may take: a `check:changed` once
 * its static gates ended or without measured room (changed-check-run.ts), and `test:unit`. On the VM on
 * 2026-12-23 the first held 3.0 to 5.1 GiB for 4 to 7 minutes after 1 to 3 minutes of static gates, and
 * all convention tests 3.9.
 */
export const UNIT_PHASE_COST = 6 * GIB;
/**
 * What a thread leaves free on the Mac for its next `check:changed`. macOS compresses and swaps idle memory
 * as a check grows, so a check takes little more than it finds free. On 2026-12-30, 6 of the Mac's 20 runs
 * started with 3.0 GiB or less: they took at most 0.4 more, one added 1.5 GiB of swap, and memory pressure
 * never reached critical. With UNIT_PHASE_COST the guard refused every thread that day (werk-flow/werkflow-planning#1511).
 * The PC keeps UNIT_PHASE_COST: that day one `test:unit` took 3.0 GiB there, and one test server held 4.6 GB
 * while the agents had 0.12 GiB left (werk-flow/werkflow-app#2029).
 */
const MAC_CHECK_RESERVE = 0.5 * GIB;
/** A type-aware lint of up to BROAD_LINT_FILES files (heavy-command.ts): 1.80 GiB for 148 on the PC. */
const SMALL_LINT_COST = 1.9 * GIB;
export type StartKind = keyof typeof START_COST;
export const isStartKind = (value: unknown): value is StartKind =>
  typeof value === 'string' && Object.hasOwn(START_COST, value);

/** The watch's `--room` answer for this machine at this moment, in bytes. */
type WatchAnswer = {
  readonly available: number;
  /** What must stay available after a start. The watch raises it while its alert is open or swap fills. */
  readonly floor: number;
  /** What all agent work together may use, where the machine limits it. */
  readonly agentLimit?: number | undefined;
  /** Why the machine takes no start of any kind, or null. */
  readonly blocked: string | null;
  readonly alerted: boolean;
  /** Whether the watch's timer wrote a sample in the last 5 minutes. */
  readonly watching: boolean;
};
type MachineRoom = Omit<WatchAnswer, 'watching'> & {
  /** The 15-minute load and the logical cores, measured as the watch measures them. */
  readonly load: number;
  readonly cores: number;
  /**
   * The load watch's normal line for this machine: its alert counts a 15-minute load under it as
   * normal. Null when the watch's script names none: its memory answer still holds, and only a
   * thread, which needs the line, is refused.
   */
  readonly normalLoad: number | null;
  readonly onMac?: boolean;
};
/** The 15-minute load and the logical cores: the kernel numbers the load watch reads. */
export type MachineLoad = { readonly load: number; readonly cores: number };
/**
 * The watch can still refuse a start when its timer stops. Without a refusal, the unwatched
 * fallback keeps the agents' limit and explains how to restore the watch.
 */
export type RoomReading =
  | { readonly room: MachineRoom }
  | { readonly unwatched: string; readonly fix: string; readonly agentLimit?: number | undefined };
export type Admission = {
  readonly admitted: boolean;
  /** False when the start is admitted without the room it costs: on an unwatched machine, or as the only heavy command. */
  readonly measured: boolean;
  /** True on a machine without a running watch, where waiting changes nothing. */
  readonly unwatched: boolean;
  readonly reason: string;
};

export type Environment = Readonly<Record<string, string | undefined>>;
type CommandResult = {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
  /** True when the program ran out of time. */
  readonly timedOut?: boolean;
};
type RunCommand = (command: string, args: readonly string[]) => CommandResult;
type ProcessRow = { readonly pid: number; readonly parent: number; readonly resident: number };
type ProcessTableRow = ProcessRow & { readonly state: string };

const gib = (bytes: number): string => (bytes / GIB).toFixed(1);

/** The folder of the machine-wide heavy slots; each `slot-<n>` file names the pid of the command that holds it. */
export const heavySlotDirectory = (environment: Environment): string =>
  environment.WERKFLOW_HEAVY_SLOT_DIR ?? join(homedir(), '.cache', 'werkflow-heavy');

/**
 * The folder with one file per process group that runs a command in this slot, named by the group's id.
 * Such a group outlives an owner that is killed, so the slot's holder ends it (heavy-slot.ts).
 */
export const heavySlotGroups = (directory: string, slot: string): string => join(directory, `groups-${slot}`);

const watchScript = (environment: Environment): string =>
  environment.WERKFLOW_LOAD_WATCH ?? join(homedir(), 'code/werkflow-planning/ops/workstation-load.py');

/** How to install the watch on this machine (docs/technical/machine-setup.md, "Set up a new machine"). */
function watchFix(platform: NodeJS.Platform): string {
  const install =
    platform === 'darwin'
      ? 'python3 ops/install-mac.py'
      : 'install -Dm644 -t ~/.config/systemd/user ops/workstation-load.service ops/workstation-load.timer && systemctl --user daemon-reload && systemctl --user enable --now workstation-load.timer';
  return `Install the load watch: in ~/code/werkflow-planning (a clone of werk-flow/werkflow-planning), run \`git pull --ff-only && ${install}\`.`;
}

/** Runs a program for at most `milliseconds`. */
export const commandRunner =
  (milliseconds: number): RunCommand =>
  (command, args) => {
    const result = spawnSync(command, args, { encoding: 'utf8', timeout: milliseconds });
    // A program that is missing or ran out of time has no output to read: its error is the reading.
    if (result.error)
      return {
        status: null,
        stdout: '',
        stderr: result.error.message,
        timedOut: errorCode(result.error) === 'ETIMEDOUT',
      };
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  };

const ANSWER_SECONDS = 10;
const runCommand = commandRunner(ANSWER_SECONDS * 1000);

function parsedRoom(text: string): WatchAnswer | undefined {
  let answer: unknown;
  try {
    answer = JSON.parse(text);
  } catch {
    // -- Unreadable readings are marked unwatched; heavy runners still enforce kernel slot limits.
    return undefined;
  }
  if (!answer || typeof answer !== 'object') return undefined;
  const available: unknown = Reflect.get(answer, 'available');
  const floor: unknown = Reflect.get(answer, 'floor');
  const agentLimit: unknown = Reflect.get(answer, 'agentLimit') ?? undefined;
  const blocked: unknown = Reflect.get(answer, 'blocked');
  const alerted: unknown = Reflect.get(answer, 'alerted');
  const watching: unknown = Reflect.get(answer, 'watching');
  if (typeof available !== 'number' || typeof floor !== 'number') return undefined;
  if (agentLimit !== undefined && typeof agentLimit !== 'number') return undefined;
  if (typeof alerted !== 'boolean' || typeof watching !== 'boolean') return undefined;
  if (blocked !== null && typeof blocked !== 'string') return undefined;
  return { available, floor, agentLimit, blocked, alerted, watching };
}

// A load that cannot be read counts as above every line.
const kernelLoad = (): MachineLoad => ({
  load: loadavg().at(2) ?? Number.POSITIVE_INFINITY,
  cores: cpus().length,
});

/**
 * The load watch's normal line per core, read from the watch itself (its
 * CLEAR_LOAD_PER_CORE), or undefined when the script names none.
 */
function normalLoadPerCore(script: string): number | undefined {
  let text: string;
  try {
    text = readFileSync(script, 'utf8');
  } catch {
    // -- The caller retains measured memory pressure and treats the optional load ceiling as unknown.
    return undefined;
  }
  const perCore = /^CLEAR_LOAD_PER_CORE = (\d+(?:\.\d+)?)\s*(?:#.*)?$/m.exec(text)?.[1];
  return perCore === undefined ? undefined : Number(perCore);
}

/** A machine too busy to answer takes no start. */
function stalledMachine(silent: string, { load, cores }: MachineLoad): { readonly room: MachineRoom } {
  const blocked = `${silent} gave no answer in ${ANSWER_SECONDS} s, as on a stalled machine; the 15-minute load is ${load.toFixed(1)} on ${plural(cores, 'core')}`;
  return { room: { available: 0, floor: 0, blocked, alerted: false, load, cores, normalLoad: null } };
}

/**
 * A timeout blocks every start. Treating it as "unwatched" admitted waiting heavy commands
 * on the PC while it stalled at load 60 (werk-flow/werkflow-app#1263).
 */
export function readMachineRoom(
  environment: Environment = process.env,
  run: RunCommand = runCommand,
  platform: NodeJS.Platform = process.platform,
  measureLoad: () => MachineLoad = kernelLoad,
): RoomReading {
  const script = watchScript(environment);
  const fix = watchFix(platform);
  if (!existsSync(script)) return { unwatched: `no load watch at ${script}`, fix };
  const result = run('python3', ['-I', script, '--room']);
  if (result.timedOut) return stalledMachine('its load watch', measureLoad());
  const room = result.status === 0 ? parsedRoom(result.stdout) : undefined;
  if (!room) {
    const detail = result.stderr.trim().split('\n').at(-1) ?? '';
    return {
      unwatched: `the load watch gave no reading (exit ${result.status}${detail && `: ${detail}`})`,
      fix,
    };
  }
  if (!room.watching && !blocksStarts(room.blocked))
    return {
      unwatched: 'the load watch has the script but its timer wrote no sample in 5 minutes',
      fix,
      agentLimit: room.agentLimit,
    };
  const perCore = normalLoadPerCore(script);
  const { load, cores } = measureLoad();
  const { available, floor, agentLimit, blocked, alerted } = room;
  const normalLoad = perCore === undefined ? null : perCore * cores;
  const onMac = platform === 'darwin';
  return { room: { available, floor, agentLimit, blocked, alerted, load, cores, normalLoad, onMac } };
}

/**
 * Every process with its parent, resident bytes and state, from one portable `ps` call. Undefined when
 * ps ran out of time.
 */
export function processTable(run: RunCommand = runCommand): ProcessTableRow[] | undefined {
  const rows: ProcessTableRow[] = [];
  const result = run('ps', ['-A', '-o', 'pid=,ppid=,rss=,stat=']);
  // Rows from a ps that failed are not every process. A missing ps has no status and no rows.
  if (result.timedOut || result.status) return undefined;
  for (const line of result.stdout.split('\n')) {
    const [pidText, parent, kibibytes, state] = line.trim().split(/\s+/);
    const pid = Number(pidText);
    if (state && Number.isInteger(pid))
      rows.push({ pid, parent: Number(parent), resident: Number(kibibytes) * 1024, state });
  }
  return rows;
}

/**
 * This machine's room and, when it is watched, its processes. Without an answer from ps in time the
 * machine is blocked: an empty table would read as "no heavy command runs" and admit a second one.
 */
export function readMachine(
  environment: Environment = process.env,
  run: RunCommand = runCommand,
  measureLoad: () => MachineLoad = kernelLoad,
): { readonly reading: RoomReading; readonly processes: readonly ProcessTableRow[] } {
  const reading = readMachineRoom(environment, run, process.platform, measureLoad);
  if (!('room' in reading)) return { reading, processes: [] };
  const processes = processTable(run);
  return processes ? { reading, processes } : { reading: stalledMachine('ps', measureLoad()), processes: [] };
}

/** A running heavy command: the resident bytes it holds, and the most it may take from now on. */
export type HeavyCommand = { readonly held: number; readonly cost: number };

/** The line a slot file gains when its command only runs unit tests (HeavySlot.enterUnitPhase). */
export const UNIT_PHASE_MARK = 'unit-phase';

type LiveSlot = {
  readonly slot: number;
  readonly owner: ProcessRow;
  readonly started: number;
  readonly cost: number;
};

/**
 * Every heavy slot whose file names a live pid, with that owner and the moment
 * it took the slot: the file's modification time, written as the slot is taken.
 * A dead owner's file counts for nothing.
 */
function liveHeavySlots(directory: string, processes: readonly ProcessRow[]): LiveSlot[] {
  if (!existsSync(directory)) return [];
  const live = new Map(processes.map((row) => [row.pid, row]));
  const slots: LiveSlot[] = [];
  for (const name of readdirSync(directory)) {
    const slot = /^slot-(\d+)$/.exec(name)?.[1];
    if (slot === undefined) continue;
    const file = join(directory, name);
    const content = readFileSync(file, 'utf8');
    const owner = live.get(Number.parseInt(content, 10));
    const cost = content.includes(UNIT_PHASE_MARK) ? UNIT_PHASE_COST : START_COST.heavy;
    if (owner) slots.push({ slot: Number(slot), owner, started: statSync(file).mtimeMs, cost });
  }
  return slots;
}

/** When each running heavy command took its slot, by slot, in epoch milliseconds. */
export function heavyStarts(directory: string, processes: readonly ProcessRow[]): Map<number, number> {
  return new Map(liveHeavySlots(directory, processes).map(({ slot, started }) => [slot, started]));
}

/** Each running heavy command: the process tree of every live pid a slot file names. */
export function runningHeavyCommands(directory: string, processes: readonly ProcessRow[]): HeavyCommand[] {
  const children = new Map<number, ProcessRow[]>();
  for (const row of processes) children.set(row.parent, [...(children.get(row.parent) ?? []), row]);
  const commands: HeavyCommand[] = [];
  for (const { owner, cost } of liveHeavySlots(directory, processes)) {
    let resident = 0;
    const seen = new Set<number>();
    for (let queue = [owner]; queue.length > 0; ) {
      const next: ProcessRow[] = [];
      for (const row of queue) {
        if (seen.has(row.pid)) continue;
        seen.add(row.pid);
        resident += row.resident;
        next.push(...(children.get(row.pid) ?? []));
      }
      queue = next;
    }
    commands.push({ held: resident, cost });
  }
  return commands;
}

/** What the running heavy commands may still take: each reserves its whole cost from its start. */
const stillReserved = (heavy: readonly HeavyCommand[]): number =>
  heavy.reduce((sum, { held, cost }) => sum + Math.max(0, cost - held), 0);

/**
 * Whether a lint of a few files may run outside the heavy slots: the machine must keep room for one heavy
 * command beside it, the running ones or, when none runs, the next one, which starts without measured room.
 * On 2026-12-25 two such lints started on the PC beside a Next build that held 4.7 GiB. Together they passed
 * the memory limit of all agent work, and lints that take a minute ran for over 19 (werk-flow/werkflow-app#1473).
 * An unwatched machine has no measured room, so there such a lint runs as before.
 * A small lint reserves nothing: two that start in the same second may both pass where one fits.
 */
export function smallLintFits(reading: RoomReading, heavy: readonly HeavyCommand[]): boolean {
  if ('unwatched' in reading) return true;
  const { available, floor, blocked } = reading.room;
  const kept = heavy.length > 0 ? stillReserved(heavy) : UNIT_PHASE_COST;
  return blocked === null && available - kept >= floor + SMALL_LINT_COST;
}

/** The share of the agents' limit that stays theirs beside a heavy command, as the watch's normal floor is of RAM. */
const AGENT_RESERVE = 0.1;

/**
 * Why this machine starts no whole-repository type check, or undefined. Where the limit of all agent work
 * never holds a heavy command beside the agents, "the only heavy command runs without measured room" is no
 * exception but every start. In the PC's four overloads of 2026-12-25 and 26 the largest program was such a
 * type check, 4.9 to 5.4 of the 9.6 GiB the agents share there (werk-flow/werkflow-app#1681).
 */
export function typeCheckRefusal(reading: RoomReading): string | undefined {
  // Never the reading's floor: that one belongs to the machine's memory when it is the tighter of the two.
  const { agentLimit } = 'room' in reading ? reading.room : reading;
  if (agentLimit === undefined || agentLimit * (1 - AGENT_RESERVE) >= START_COST.heavy) return undefined;
  return `Refused: this machine runs no type check of the whole repository. All agent work here shares ${gib(agentLimit)} GiB, and the check takes about 5 of them. Push the draft: its \`Check\` runs it. Here, run the focused tests and \`bun run lint <files>\`.`;
}

const START_NOUN = { heavy: 'command', setup: 'setup', device: 'device' } as const;

const plural = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

/**
 * The watch blocks every start on a macOS memory pressure of warn (its
 * `blocked`). Warn alone is no refusal here: on 2026-11-13 the Mac read warn
 * with one agent, load 2.8 on 11 cores and 3.1 GB available, the owner's
 * browsers holding the memory (werk-flow/werkflow-app#454). The measured
 * memory decides instead. Critical and every load block still refuse.
 */
const PRESSURE_WARN = 'macOS reports memory pressure: warn';
const blocksStarts = (blocked: string | null): boolean => blocked !== null && blocked !== PRESSURE_WARN;

/**
 * Whether a start fits this machine now, with the numbers.
 * A macOS memory pressure of warn alone refuses nothing (PRESSURE_WARN).
 *
 * A running heavy command reserves its whole cost from the moment it starts, so
 * the room for anything new is what is available minus what each has not used yet.
 * - heavy: the first one runs whenever the machine is not blocked, so a machine
 *   full of idle agents still verifies, one command at a time. Each further one
 *   needs its cost in room above the floor, and a 15-minute load under the watch's
 *   normal line: each `check:changed` runs eslint, tsc, knip and unit tests at once,
 *   and on 2026-11-17 memory let six start on the 32 GB VM, which took it to load 74
 *   on 16 cores.
 * - setup and device: their cost in room above the floor.
 * - thread: the machine, heavy commands aside, must still fit one `check:changed`
 *   after the thread, because every implementation thread ends in one. Its large steps
 *   take turns where the room is short, so it counts UNIT_PHASE_COST: the 16 GB PC grants
 *   all agent work 9.6 GiB and never fits a whole one above the floor.
 *   On the Mac it counts MAC_CHECK_RESERVE, and only what is free now: 2.8 GiB for one thread.
 *   A thread that leaves no room for it only adds a waiter. `threads` started in one call
 *   each cost an agent and share that one heavy command, since heavy commands take turns.
 *   Its 15-minute load must also be under the watch's normal line: on 2026-11-14 the VM ran
 *   at 29 to 55 on 16 cores with memory to spare, and a setup there waited an hour.
 * A machine without the watch admits a heavy command, a setup and a device,
 * and refuses a thread.
 */
export function admission(
  start: StartKind,
  reading: RoomReading,
  heavy: readonly HeavyCommand[],
  threads = 1,
): Admission {
  if ('unwatched' in reading) {
    const reason = `This machine's memory is not measured: ${reading.unwatched}. ${reading.fix}`;
    return { admitted: start !== 'thread', measured: false, unwatched: true, reason };
  }
  const { available, floor, load, cores, normalLoad, blocked, onMac } = reading.room;
  if (blocksStarts(blocked))
    return {
      admitted: false,
      measured: false,
      unwatched: false,
      reason: `This machine takes no start now: ${blocked}.`,
    };
  const cost = START_COST[start];
  const running =
    heavy.length === 0 ? 'no heavy command runs' : `${plural(heavy.length, 'heavy command')} running`;
  if (start === 'thread') {
    // A watch without its normal line still answers for memory, so every other start keeps its
    // measurement; a thread needs the line, and waiting does not add it.
    if (normalLoad === null)
      return {
        admitted: false,
        measured: false,
        unwatched: true,
        reason:
          "This machine's load is not measured: its load watch names no normal load line (CLEAR_LOAD_PER_CORE). Update werkflow-planning (git -C ~/code/werkflow-planning pull) so the watch has it.",
      };
    const held = onMac ? 0 : heavy.reduce((sum, command) => sum + command.held, 0);
    const reserve = onMac ? MAC_CHECK_RESERVE : UNIT_PHASE_COST;
    const needed = floor + reserve + cost * threads;
    const fits = available + held >= needed && load < normalLoad;
    return {
      admitted: fits,
      measured: fits,
      unwatched: false,
      reason: `${gib(available)} GiB available${onMac ? '' : ` plus ${gib(held)} held by heavy commands`} (${running}); ${threads === 1 ? 'a thread needs' : `${threads} threads need`} ${gib(needed)}: the floor of ${gib(floor)}, ${gib(reserve)} for a check:changed and ${gib(cost)} for each agent. The 15-minute load is ${load.toFixed(1)} on ${plural(cores, 'core')}; a thread needs it under ${normalLoad.toFixed(1)}, the load watch's normal line.`,
    };
  }
  const lineReason =
    normalLoad !== null && load >= normalLoad
      ? `The 15-minute load is ${load.toFixed(1)} on ${plural(cores, 'core')}, at or above ${normalLoad.toFixed(1)}, the load watch's normal line, and ${running}`
      : null;
  if (start === 'heavy' && heavy.length > 0 && lineReason)
    return {
      admitted: false,
      measured: false,
      unwatched: false,
      reason: `${lineReason}; a further one waits until the load falls under the line or the running ones end.`,
    };
  const reserved = stillReserved(heavy);
  const room = available - reserved;
  const numbers = `${gib(room)} GiB of room (${gib(available)} available, ${gib(reserved)} still reserved, ${running}); it needs ${gib(floor + cost)}: the floor of ${gib(floor)} and ${gib(cost)} for the ${START_NOUN[start]}.`;
  const measured = room >= floor + cost;
  // Above the line the only heavy command runs unmeasured, so it may take slot 0 alone: two that
  // start together cannot both pass as the only one (offeredHeavySlots).
  if (start === 'heavy' && heavy.length === 0 && lineReason)
    return {
      admitted: true,
      measured: false,
      unwatched: false,
      reason: `${lineReason}; it is the only heavy command, so it runs.`,
    };
  if (start === 'heavy' && heavy.length === 0 && !measured)
    return {
      admitted: true,
      measured,
      unwatched: false,
      reason: `${numbers} It is the only heavy command, so it runs without measured room.`,
    };
  return { admitted: measured, measured, unwatched: false, reason: numbers };
}

/**
 * Measures until the start is admitted, and returns that verdict, or the first
 * unwatched one, where waiting changes nothing. `waiting` hears the first
 * refusal; `pause` runs between two measurements.
 */
export async function waitForAdmission(
  measure: () => Admission,
  waiting: (verdict: Admission) => void,
  pause: () => Promise<void>,
): Promise<Admission> {
  for (let first = true; ; first = false) {
    const verdict = measure();
    if (verdict.admitted || verdict.unwatched) return verdict;
    if (first) waiting(verdict);
    await pause();
  }
}

/** Whether a lint of a few files may run outside the heavy slots on this machine, measured now. */
export function smallLintFitsNow(environment: Environment = process.env): boolean {
  const { reading, processes } = readMachine(environment);
  return smallLintFits(reading, runningHeavyCommands(heavySlotDirectory(environment), processes));
}

/** The admission of a start on this machine, measured now. */
export function measuredAdmission(
  start: StartKind,
  environment: Environment = process.env,
  threads = 1,
): Admission {
  const { reading, processes } = readMachine(environment);
  return admission(start, reading, runningHeavyCommands(heavySlotDirectory(environment), processes), threads);
}
