import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

import { type BoatClient, type BoatUsage, BoatError, FAILED_STATES, READY_STATES } from './boat-api';
import { BoatBudgetRefusal } from './boat-budget';
import { permanent } from './boat-transfer';
import { queuedStart, type StartQueue } from './start-queue';

const POLL_MS = 2_000;
/**
 * How long a run waits while no status read succeeds: the command keeps running on the machine
 * meanwhile, and its output is read from the last offset once Boat answers again. On 2026-12-22 a
 * run gave up on a 502 after 15 reads and lost 11 finished groups (werk-flow/werkflow-planning#1133).
 */
const OUTAGE_MS = 15 * 60_000;
/**
 * A script's last line, `[boat] done, exit <code>`, says it ended. Boat has kept reporting such a
 * command as running for 50 minutes after it ended, on a billed machine, so this many reads after
 * the line the run stops the command and goes on with that exit code.
 */
const DONE_LINE = /^\[boat\] done, exit (\d+)\n/m;
const DONE_READS = 30;
/** A deletion is asynchronous; Boat usually completes it in seconds, rarely in minutes. */
const DELETION_WAIT_MS = 120_000;
const RUN_DELETION_MS = 15_000;

/**
 * Even if Ctrl-C arrives mid-request, allow 10 s to find a lost start and 15 s to delete it
 * before the parent kills the verifier after 30 s. Otherwise the API's request timeout applies.
 */
function cleanupDeadline(signal: AbortSignal | undefined, ms: number): AbortSignal {
  if (!signal) return AbortSignal.timeout(DELETION_WAIT_MS);
  if (signal.aborted) return AbortSignal.timeout(ms);
  const deadline = new AbortController();
  signal.addEventListener('abort', () => setTimeout(() => deadline.abort(), ms).unref(), { once: true });
  return deadline.signal;
}

type MachineOptions = StartQueue & {
  /** The saved snapshot to start from, or undefined for Boat's base image. */
  from: string | undefined;
  name: string;
  ttlSeconds: number;
  /**
   * A run machine keeps no snapshot, so an auto-stop erases it, and no monitoring, so Boat keeps no
   * command output after it. Only the machine that becomes the saved snapshot keeps both.
   */
  purpose: 'run' | 'snapshot';
  /** Labels beside `purpose`, by which a later run finds the machine again. */
  labels?: Record<string, string>;
};

export type Machine = {
  id: string;
  client: BoatClient;
  log: (line: string) => void;
  /** How often a run reads the command's status; a test's stand-in shortens it. */
  pollMs?: number;
  /** How long a run waits while no status read succeeds; OUTAGE_MS by default. */
  outageMs?: number;
  /** The checkout that records the run's cost (boat-runs.ts). */
  repository?: string;
};

/** Creates a large, credential-free machine and waits until it accepts commands. */
export async function createMachine(client: BoatClient, options: MachineOptions): Promise<Machine> {
  const runSignal = options.purpose === 'run' ? options.signal : undefined;
  let lost: string | undefined;
  let accepted: string | undefined;
  const id = await queuedStart(client, options, async (deadline) => {
    // The start's idempotency key is also its label, so a start whose answer was lost can be found.
    const start = randomUUID().replaceAll('-', '');
    // The ticket's release can still fail after Boat has returned the machine id.
    accepted = await client
      .create(
        {
          type: 'large',
          noEnv: true,
          snapshots: options.purpose === 'snapshot',
          monitoring: options.purpose === 'snapshot',
          failFast: true,
          ttlSeconds: options.ttlSeconds,
          name: options.name,
          labels: { ...options.labels, purpose: 'werkflow-verify', start },
          ...(options.from ? { from: options.from } : {}),
        },
        start,
        deadline,
      )
      .catch((error: unknown) => {
        // Explicit refusals need no recovery. Keep looking for starts after ambiguous failures.
        const refused = error instanceof BoatError && [401, 402, 403, 429, 503].includes(error.status);
        if (!refused && !(error instanceof BoatBudgetRefusal)) lost = start;
        throw error;
      });
    return accepted;
  }).catch(async (error: unknown) => {
    if (accepted) await deleteMachine({ id: accepted, client, log: options.log }, runSignal);
    else if (lost) await deleteLostStart(client, lost, options.log, runSignal);
    throw error;
  });
  const machine = { id, client, log: options.log };
  try {
    const deadline = Date.now() + 300_000;
    for (;;) {
      options.signal.throwIfAborted();
      const { state } = await client.sandbox(id, options.signal);
      options.signal.throwIfAborted();
      if (READY_STATES.has(state)) return machine;
      if (FAILED_STATES.has(state) || Date.now() > deadline)
        throw new Error(`Boat machine ${id} did not become ready (state ${state}).`);
      await delay(POLL_MS, undefined, { signal: options.signal });
    }
  } catch (error) {
    await deleteMachine(machine, runSignal);
    throw error;
  }
}

/**
 * Deletes the machine a failed create may still have started: Boat can accept a start whose answer
 * never arrives, and that machine would bill unseen until its time limit (werk-flow/werkflow-planning#833).
 * Only a machine that carries this start's label is deleted.
 */
async function deleteLostStart(
  client: BoatClient,
  start: string,
  log: (line: string) => void,
  runSignal: AbortSignal | undefined,
): Promise<void> {
  const lookup = cleanupDeadline(runSignal, 10_000);
  const found = await client.list({ start }, lookup).catch((error: unknown) => {
    // -- The failed create still throws; a failed search is logged, and Boat's time limit ends such a machine.
    log(`Looking for a machine the failed start may have left failed: ${String(error)}.`);
    return [];
  });
  const deletions = [];
  for (const { id, labels } of found) {
    if (labels?.start !== start) continue;
    log(`Boat started machine ${id}, though its answer was lost; it is deleted.`);
    deletions.push(deleteMachine({ id, client, log }, runSignal));
  }
  await Promise.all(deletions);
}

/**
 * Runs a bash script on the machine and streams its output to `write` until it exits. Boat
 * reports a command it lost, a memory kill or a stop through the status; each is an error here.
 */
export async function runScript(
  machine: Machine,
  script: string,
  write: { stdout: (text: string) => void; stderr: (text: string) => void },
  signal?: AbortSignal,
): Promise<{ exitCode: number; oomKilled: boolean }> {
  const { client, id } = machine;
  signal?.throwIfAborted();
  const processId = await client.start(id, `bash -lc ${shellQuote(script)}`, signal);
  const offsets = { stdout: 0, stderr: 0 };
  const outageMs = machine.outageMs ?? OUTAGE_MS;
  let outageSince: number | undefined;
  // The output's end, where the done line appears, and the reads since it did.
  let tail = '';
  let done: { exitCode: number; reads: number } | undefined;
  for (;;) {
    signal?.throwIfAborted();
    let status;
    try {
      status = await client.status(id, processId, offsets, signal);
      outageSince = undefined;
    } catch (error) {
      signal?.throwIfAborted();
      if (permanent(error)) throw error;
      if (outageSince === undefined) {
        outageSince = Date.now();
        machine.log(
          `Reading the command's status on ${id} failed (${String(error)}); it keeps running there, and this waits up to ${outageMs / 60_000} min for Boat.`,
        );
      }
      if (Date.now() - outageSince >= outageMs) throw error;
      await delay(machine.pollMs ?? POLL_MS, undefined, { signal });
      continue;
    }
    signal?.throwIfAborted();
    if (status.stdout) write.stdout(status.stdout);
    if (status.stderr) write.stderr(status.stderr);
    tail = (tail + status.stdout).slice(-4_096);
    const announced = done ? undefined : DONE_LINE.exec(tail);
    if (announced) done = { exitCode: Number(announced[1]), reads: 0 };
    if (done && status.running && ++done.reads > DONE_READS) {
      machine.log(
        `The script on ${id} printed its last line ${DONE_READS} reads ago, but Boat still reports it running; it is stopped, and the run goes on with exit ${done.exitCode}.`,
      );
      await client.stop(id, processId, signal).catch((error: unknown) => {
        // -- The script already ended its work; a failed stop leaves a process the machine's deletion ends.
        machine.log(`Stopping the command on ${id} failed: ${String(error)}.`);
      });
      signal?.throwIfAborted();
      return { exitCode: done.exitCode, oomKilled: false };
    }
    offsets.stdout = status.stdoutNextOffset ?? offsets.stdout + Buffer.byteLength(status.stdout);
    offsets.stderr = status.stderrNextOffset ?? offsets.stderr + Buffer.byteLength(status.stderr);
    if (status.more) continue;
    if (status.status === 'lost') throw new Error(`Boat lost the command on machine ${id}.`);
    if (!status.running) return { exitCode: status.exitCode ?? 1, oomKilled: status.oomKilled ?? false };
    await delay(machine.pollMs ?? POLL_MS, undefined, { signal });
  }
}

/** The machine's cost so far, or undefined when Boat does not answer. */
export async function machineUsage(machine: Machine, signal?: AbortSignal): Promise<BoatUsage | undefined> {
  const usage = await machine.client
    .usage(machine.id, signal)
    .catch(
      () => /* -- Usage is optional cost reporting and cannot turn a failed verification into a pass. */ null,
    );
  return usage ?? undefined;
}

/**
 * A run waits briefly for confirmation after acceptance. An interrupted run shares that time
 * between the DELETE and confirmation.
 * An organization key may not read the deletion operation (403 api_key_org_forbidden), so a 404
 * on the sandbox confirms the deletion: Boat removes it from every read once the operation exists.
 */
export async function deleteMachine(machine: Machine, runSignal?: AbortSignal): Promise<boolean> {
  const { client, id, log } = machine;
  const deletion = cleanupDeadline(runSignal, RUN_DELETION_MS);
  let confirmation: AbortSignal | undefined;
  try {
    await client.delete(id, deletion);
    confirmation = runSignal && !runSignal.aborted ? AbortSignal.timeout(RUN_DELETION_MS) : deletion;
    for (;;) {
      await client.sandbox(id, confirmation);
      await delay(POLL_MS, undefined, { signal: confirmation });
    }
  } catch (error) {
    // -- Deletion failure is logged and the machine's configured auto-stop bounds its lifetime.
    if (confirmation && error instanceof BoatError && error.status === 404) return true;
    if (confirmation?.aborted)
      log(`Boat accepted the deletion of machine ${id} and purges it in the background.`);
    else
      log(
        `Deleting Boat machine ${id} failed: ${error instanceof Error ? error.message : String(error)}. Its auto-stop erases it.`,
      );
    return false;
  }
}

/** A string as one single-quoted shell word. */
export function shellQuote(text: string): string {
  return `'${text.replaceAll("'", `'\\''`)}'`;
}
