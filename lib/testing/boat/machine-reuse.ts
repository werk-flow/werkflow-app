import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { join, resolve } from 'node:path';

import { z } from '../../zod';
import { startUserService } from '../user-service';

import { type BoatClient, BoatError, READY_STATES, boatClient } from './boat-api';
import { boatBudget } from './boat-budget';
import { readBoatKey } from './boat-key';
import {
  type Machine,
  createMachine,
  deleteMachine,
  machineUsage,
  runScript,
  shellQuote,
} from './boat-machine';
import { boatRunStart, recordBoatRun } from './boat-runs';
import { MARK_IDLE, claimKeptMachine, takeIdleMachineElsewhere, workstationLabel } from './machine-eviction';
import { mainWipeScript } from './main-wipe-script';

// One Boat machine serves a checkout's consecutive verification runs, because Boat counts every
// create as a start (docs/technical/boat-verification.md#machine-reuse). After a run the machine is
// wiped back to what the snapshot holds and kept for IDLE_SECONDS; a run in the same checkout takes
// it, or a reaper deletes it. Boat's auto-stop erases it in any case MACHINE_TTL_SECONDS after its
// creation, whatever the workstation does: the key may not move that deadline (no sandbox.update).

/** A machine's whole life: Boat stops it, and without snapshots erases it, this long after its creation. */
const MACHINE_TTL_SECONDS = 3 * 3_600;
/** How long a run waits to see Boat drop a machine it deleted, after Boat accepted the deletion. */
const RUN_DELETION_CONFIRM_MS = 15_000;
/** How long a wiped machine waits for the next run in its checkout before it is deleted. */
const IDLE_SECONDS = 5 * 60;
/** The life a kept machine needs left to take a run, so Boat's auto-stop never cuts one short. */
const RUN_LIFE_SECONDS = 60 * 60;
/**
 * How much longer a group runs on a Boat machine, one group after another, than its recorded time on
 * a CI runner (group-durations.json). A 55-group run on 2026-12-18 took at least 1.62 times as long
 * and was cut off by the machine's end. The lead's own estimate from that run, not an owner's value.
 */
const BOAT_PACE = 1.7;
/**
 * What each SQL group counts, since group-durations.json records none and its default is a browser
 * group's. In a CI run of 2026-12-22 the 80 groups took 90 s together, 1.1 s each on average.
 */
const SQL_GROUP_SECONDS = 5;
/** Before the first group: unpack, install, stack and build; after the last: the results and the wipe. */
const RUN_OVERHEAD_SECONDS = 20 * 60;

/**
 * The life the `RUN` groups of a `test:plan` output need from one machine, with `seconds` each group's
 * recorded time, or why even a new machine cannot hold them.
 */
export function runLife(
  plan: string,
  seconds: (id: string) => number,
): { life: number } | { refused: string } {
  const groups = [...plan.matchAll(/^RUN +(\S+) \|/gm)].map(([, id]) => id ?? '');
  const counted = groups.map((id) => (id.startsWith('sql:') ? SQL_GROUP_SECONDS : seconds(id)));
  const life = Math.ceil(RUN_OVERHEAD_SECONDS + BOAT_PACE * counted.reduce((sum, each) => sum + each, 0));
  if (life <= MACHINE_TTL_SECONDS) return { life };
  const hours = (life / 3_600).toFixed(1);
  return {
    refused: `the plan is too long for Boat: its ${groups.length} groups need about ${hours} h on one Boat machine, which lives ${MACHINE_TTL_SECONDS / 3_600} h. Split them with --group into runs of fewer groups.`,
  };
}
/** One file per kept machine, named by its checkout; only the workstation's own processes read it. */
const IDLE_RECORDS = join(homedir(), '.cache', 'werkflow-boat', 'idle-machines');

const recordSchema = z.object({ id: z.string().regex(/^bx_[a-z0-9]{8}$/) });

const sleep = (milliseconds: number) => new Promise((done) => setTimeout(done, milliseconds));

/** The label that ties a machine to one checkout on one workstation, without naming either. */
function checkoutLabel(repository: string, host = hostname()): string {
  return createHash('sha256').update(`${host}\0${repository}`).digest('hex').slice(0, 16);
}

/**
 * The machine id in the idle record at `path`, or undefined when another taker was first. A rename
 * hands each record to exactly one taker, a run or the reaper, so two never share a machine.
 */
function takeIdleRecord(path: string): string | undefined {
  const taken = `${path}.taken-${randomUUID()}`;
  try {
    renameSync(path, taken);
  } catch {
    // -- An unclaimed idle record grants no reuse; the caller provisions a machine instead.
    return undefined;
  }
  try {
    return recordSchema.parse(JSON.parse(readFileSync(taken, 'utf8'))).id;
  } catch {
    // -- An invalid idle record grants no reuse; the caller provisions a machine instead.
    return undefined;
  } finally {
    rmSync(taken, { force: true });
  }
}

/**
 * Takes every idle record in `folder` that `chosen` picks by name and age, oldest first, and answers
 * their ids. A record a run already took is renamed away, so it is never among them.
 */
function takeIdleRecords(folder: string, chosen: (name: string, ageMs: number) => boolean): string[] {
  let names: string[];
  try {
    names = readdirSync(folder);
  } catch {
    // -- No readable idle directory means no reusable machines, never a successful verification.
    return [];
  }
  return names
    .flatMap((name) => {
      try {
        return name.endsWith('.json')
          ? [{ name, ageMs: Date.now() - statSync(join(folder, name)).mtimeMs }]
          : [];
      } catch {
        // -- A vanished idle record offers no machine for reuse.
        return [];
      }
    })
    .sort((a, b) => b.ageMs - a.ageMs)
    .flatMap(({ name, ageMs }) => (chosen(name, ageMs) ? (takeIdleRecord(join(folder, name)) ?? []) : []));
}

/** Asks Boat to delete a machine no run will use; a refusal leaves it to its auto-stop. */
async function deleteLeftover(client: BoatClient, id: string, log: (line: string) => void): Promise<void> {
  await client.delete(id).catch((error: unknown) => {
    // -- Cleanup failure is logged and the unused machine's configured auto-stop bounds its lifetime.
    log(`Deleting the leftover Boat machine ${id} failed (${String(error)}); its auto-stop erases it.`);
  });
}

/** Records machine `id` as idle for `checkout` and answers the record's path. */
function writeIdleRecord(checkout: string, id: string, folder: string): string {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const path = join(folder, `${checkout}--${randomUUID()}.json`);
  // A taker reads only names that end in .json, so it never reads a record half written.
  writeFileSync(`${path}.writing`, JSON.stringify({ id }), { mode: 0o600 });
  renameSync(`${path}.writing`, path);
  return path;
}

/**
 * Seconds until Boat stops the machine, or 0 when it is gone, not ready or would never stop by
 * itself. Any other refusal throws, so the run falls back instead of paying for a new machine.
 */
async function lifeLeft(client: BoatClient, id: string): Promise<number> {
  let sandbox;
  try {
    sandbox = await client.sandbox(id);
  } catch (error) {
    if (error instanceof BoatError && error.status === 404) return 0;
    throw error;
  }
  if (!READY_STATES.has(sandbox.state) || !sandbox.archiveAfter) return 0;
  const stopsAt = Date.parse(sandbox.archiveAfter);
  // A deadline that does not parse is no deadline Boat is known to keep.
  return Number.isFinite(stopsAt) ? (stopsAt - Date.now()) / 1_000 : 0;
}

/** Reads the wipe script's text for `repository`: origin/main's copy, or a test's stand-in. */
type WipeScript = (repository: string) => string;

/** The command that runs the wipe script's text `script` with `args`, sent as text. */
function wipeCommand(script: string, args: readonly string[]): string {
  return `set -- ${args.map(shellQuote).join(' ')}\n${script}`;
}

/**
 * Runs the wipe script. A non-zero exit throws with the streamed or saved reason, or a short output tail.
 */
async function runWipe(machine: Machine, command: string, signal: AbortSignal): Promise<void> {
  type Stream = 'stdout' | 'stderr';
  const chunks: { stream: Stream; text: string }[] = [];
  const { exitCode } = await runScript(
    machine,
    command,
    {
      stdout: (text) => chunks.push({ stream: 'stdout', text }),
      stderr: (text) => chunks.push({ stream: 'stderr', text }),
    },
    signal,
  );
  if (exitCode === 0) return;
  // Unanchored: stdout and stderr interleave, so the line may follow output without a newline.
  const output = chunks.map(({ text }) => text).join('');
  const failureLine = /\[boat\] wipe failed: ([^\n]*)/;
  const reason = failureLine.exec(output)?.[1];
  if (reason?.trim()) throw new Error(reason);
  const saved = await machine.client
    .runCommand(machine.id, 'cat /var/lib/werkflow-pristine/wipe-failure', signal)
    .catch(() => {
      // -- An unavailable diagnostic leaves the wipe's output tail and the deletion path intact.
      return undefined;
    });
  const savedReason = saved?.exitCode === 0 ? failureLine.exec(saved.stdout)?.[1] : undefined;
  if (savedReason?.trim()) throw new Error(savedReason);
  // Boat can return the rest of a line in a later page, after output from the other stream.
  const pending = new Map<Stream, { text: string; lines: string[] }>();
  const pages = chunks.map(({ stream, text }) => {
    const lines = ((pending.get(stream)?.text ?? '') + text).split('\n');
    pending.set(stream, { text: lines.pop() ?? '', lines });
    return lines;
  });
  // Place unfinished lines with the last chunk that contributed to them.
  for (const { text, lines } of pending.values()) lines.push(text);
  const tail = pages
    .flat()
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(-3)
    .join(' | ')
    .slice(-300)
    .trimStart();
  throw new Error(`the wipe exited ${exitCode}${tail ? `: ${tail}` : ''}`);
}

/**
 * This checkout's kept machine with the most life left, when that is a run's life, else a new one
 * from `from`. Every other machine of the checkout is left over, from a killed run or past its use,
 * and is deleted, as is any machine of this workstation whose idle window passed without its reaper.
 * A kept machine another workstation evicted meanwhile is not taken. A start refused at the machine
 * limit evicts this workstation's idle machines, or else one another workstation kept idle for over
 * 3 minutes (machine-eviction.ts), and is tried once more. A new machine first records what its
 * snapshot holds, which every later wipe restores. Over the Boat budget it takes and starts no
 * machine and throws BoatBudgetRefusal; the kept ones wait for their reapers.
 */
export async function acquireMachine(
  client: BoatClient,
  input: {
    repository: string;
    from: string;
    name: string;
    log: (line: string) => void;
    signal: AbortSignal;
    /** The idle records' folder; a test's stand-in. */
    records?: string;
    wipeScript?: WipeScript;
    /** The life this run needs (`runLife`); a kept machine with less is not taken. */
    life?: number | undefined;
  },
): Promise<{ machine: Machine; reused: boolean }> {
  const needed = Math.max(RUN_LIFE_SECONDS, input.life ?? 0);
  const checkout = checkoutLabel(input.repository);
  const folder = input.records ?? IDLE_RECORDS;
  // A reaper can die with its workstation process; the next run here deletes what it left.
  for (const id of takeIdleRecords(folder, (_name, ageMs) => ageMs > IDLE_SECONDS * 1_000))
    await deleteLeftover(client, id, input.log);
  input.log(client.withinBudget());
  let kept: { id: string; life: number } | undefined;
  const taken = takeIdleRecords(folder, (name) => name.startsWith(`${checkout}--`));
  try {
    for (const id of taken) {
      const life = await lifeLeft(client, id);
      if (life >= needed && life > (kept?.life ?? 0)) kept = { id, life };
    }
    if (kept && !(await claimKeptMachine(client, kept.id, input.signal))) {
      input.log(`Boat machine ${kept.id} was taken by another workstation at the machine limit.`);
      kept = undefined;
    }
    // A refused listing throws, as any Boat failure before the run does: the run falls back.
    for (const { id } of await client.list({ purpose: 'werkflow-verify', checkout }))
      if (id !== kept?.id) await deleteLeftover(client, id, input.log);
    // Asked again after those calls: a reading that aged out meanwhile hands over no machine.
    if (kept) client.withinBudget();
  } catch (error) {
    // The records are taken, so no reaper deletes these machines any more: this run does.
    for (const id of taken) await deleteLeftover(client, id, input.log);
    throw error;
  }
  if (kept)
    return { machine: { id: kept.id, client, log: input.log, repository: input.repository }, reused: true };
  // Read before the start, so a script that cannot be read costs no start.
  const record = wipeCommand((input.wipeScript ?? mainWipeScript)(input.repository), ['record']);
  const create = () =>
    createMachine(client, {
      from: input.from,
      name: input.name,
      ttlSeconds: MACHINE_TTL_SECONDS,
      purpose: 'run',
      labels: { checkout, workstation: workstationLabel() },
      log: input.log,
      signal: input.signal,
    });
  let machine: Machine;
  try {
    machine = await create();
  } catch (error) {
    // Kept machines count toward the machines a member, and the plan, may run at once. At that
    // limit, this workstation's idle ones go, oldest first, or else one another workstation kept
    // idle for long, and the start is tried once more. Boat out of capacity or without a ready
    // machine is no limit of ours: deleting would not help.
    const limit =
      error instanceof BoatError &&
      error.status === 429 &&
      (error.code === 'member_limit_reached' || error.code === 'limit_reached')
        ? error.code
        : undefined;
    const evicted: string[] = [];
    // A record outlives its machine when another workstation evicted it; such a record frees nothing.
    for (const id of limit ? takeIdleRecords(folder, () => true) : [])
      if ((await lifeLeft(client, id).catch(() => 1)) > 0) evicted.push(id);
    if (limit && !evicted.length) evicted.push(...(await takeIdleMachineElsewhere(client, input.signal)));
    if (!evicted.length) throw error;
    for (const id of evicted) {
      input.log(`Boat refused a start at the machine limit (${limit}); deleting the idle machine ${id}.`);
      // Confirmed, so the machine no longer counts when the start is tried again.
      await deleteMachine({ id, client, log: input.log }, RUN_DELETION_CONFIRM_MS);
    }
    machine = await create();
  }
  try {
    await runWipe(machine, record, input.signal);
  } catch (error) {
    await deleteMachine(machine);
    throw error;
  }
  return { machine: { ...machine, repository: input.repository }, reused: false };
}

/**
 * Runs `work` on a started machine, then hands the machine to `keep` when `work` returned a result,
 * and deletes it when `keep` declines or fails, `work` failed or the user interrupted. Its last line
 * says whether the machine was kept or why it was deleted, with its cost so far, which a checkout's
 * machine also records for scripts/ci-cost.ts (boat-runs.ts). A Ctrl-C during that cleanup still
 * stops the run: no fallback to a local run follows an interruption.
 */
export async function withMachine<T>(
  machine: Machine,
  signal: AbortSignal,
  work: () => Promise<T>,
  /** True when it kept the machine, else why not. */
  keep: (result: T) => Promise<true | string> = async () => 'the run keeps no machine',
  /** The commit the run tests, as its packing read it (`testedCommit`); null when unknown. */
  head: string | null = null,
): Promise<T> {
  let returned: { result: T } | undefined;
  const started = machine.repository ? boatRunStart(machine.repository, head) : undefined;
  try {
    returned = { result: await work() };
  } finally {
    // Read before the keep, so nothing awaits between the keep's last interruption check and the end.
    const usage = await machineUsage(machine);
    if (machine.repository && started)
      recordBoatRun(machine.repository, { machine: machine.id, started, usage });
    let kept: true | string = signal.aborted ? 'interrupted' : 'the run ended without a result';
    if (returned && !signal.aborted)
      kept = await keep(returned.result).catch(
        (error: unknown) => `wipe failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    // The run's user waits on this deletion, so its confirmation is short.
    if (kept !== true) await deleteMachine(machine, RUN_DELETION_CONFIRM_MS);
    const cost = usage ? `${Math.round(usage.seconds / 2)} s of large, $${usage.dollars.toFixed(4)}` : '';
    machine.log(
      kept === true
        ? `Boat machine ${machine.id} wiped and kept ${IDLE_SECONDS / 60} min for this checkout's next run${cost ? `; ${cost} so far` : ''}.`
        : `Boat machine ${machine.id} deleted: ${kept.replace(/\.$/, '')}${cost ? `; ${cost}` : ''}.`,
    );
  }
  signal.throwIfAborted();
  return returned.result;
}

/**
 * Starts the reaper of one idle record (scripts/boat/reap-idle-machine.ts) outside the agent's systemd
 * scope: a reaper that ends with its agent leaves the machine billed until its auto-stop.
 */
function startReaper(repository: string, record: string): void {
  const script = resolve(repository, 'scripts/boat/reap-idle-machine.ts');
  if (startUserService([process.execPath, script, record])) return;
  spawn(process.execPath, [script, record], { detached: true, stdio: 'ignore' }).unref();
}

/**
 * Wipes the machine after a run and keeps it for this checkout's next run, with a reaper that deletes
 * it after IDLE_SECONDS unless a run took it. True when kept, else why not, such as too little of its
 * life left for another run; a failed wipe throws. Unless kept, the caller then deletes the machine.
 */
export async function keepMachine(
  machine: Machine,
  input: {
    repository: string;
    form: 'main' | 'linked';
    signal: AbortSignal;
    records?: string;
    wipeScript?: WipeScript;
  },
  reaper: (repository: string, record: string) => void = startReaper,
): Promise<true | string> {
  if ((await lifeLeft(machine.client, machine.id)) < RUN_LIFE_SECONDS)
    return 'under an hour of its life left';
  const script = (input.wipeScript ?? mainWipeScript)(input.repository);
  await runWipe(
    machine,
    wipeCommand(script, ['wipe', input.repository, input.form]) + MARK_IDLE,
    input.signal,
  );
  // A Ctrl-C deletes the machine: nothing is kept once the user interrupted.
  if (input.signal.aborted) return 'interrupted';
  const checkout = checkoutLabel(input.repository);
  reaper(input.repository, writeIdleRecord(checkout, machine.id, input.records ?? IDLE_RECORDS));
  return true;
}

/**
 * Deletes the machine of the idle record at `record` after `idleMs`, unless a run took the record
 * first. When this process dies, Boat's auto-stop still erases the wiped machine.
 */
export async function reapIdleMachine(
  record: string,
  idleMs = IDLE_SECONDS * 1_000,
  client: () => BoatClient | undefined = () => {
    const key = readBoatKey();
    return key.kind === 'usable' ? boatClient(key.key, boatBudget) : undefined;
  },
): Promise<void> {
  await sleep(idleMs);
  const id = takeIdleRecord(record);
  const signed = id === undefined ? undefined : client();
  if (id === undefined || signed === undefined) return;
  await deleteMachine({ id, client: signed, log: () => undefined });
}
