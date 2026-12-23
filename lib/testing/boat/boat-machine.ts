import { randomUUID } from 'node:crypto';

import { type BoatClient, type BoatUsage, BoatError, FAILED_STATES, READY_STATES } from './boat-api';
import { BoatBudgetRefusal } from './boat-budget';
import { queuedStart, type StartQueue } from './start-queue';

const POLL_MS = 2_000;
/**
 * A script's last line, `[boat] done, exit <code>`, says it ended. Boat has kept reporting such a
 * command as running for 50 minutes after it ended, on a billed machine, so this many reads after
 * the line the run stops the command and goes on with that exit code.
 */
const DONE_LINE = /^\[boat\] done, exit (\d+)\n/m;
const DONE_READS = 30;
/** A deletion is asynchronous; Boat usually completes it in seconds, rarely in minutes. */
const DELETION_WAIT_MS = 120_000;

const sleep = (milliseconds: number) => new Promise((done) => setTimeout(done, milliseconds));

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
  /** The checkout that records the run's cost (boat-runs.ts). */
  repository?: string;
};

/** Creates a large, credential-free machine and waits until it accepts commands. */
export async function createMachine(client: BoatClient, options: MachineOptions): Promise<Machine> {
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
    if (accepted) await deleteMachine({ id: accepted, client, log: options.log });
    else if (lost) await deleteLostStart(client, lost, options.log);
    throw error;
  });
  const machine = { id, client, log: options.log };
  try {
    const deadline = Date.now() + 300_000;
    for (;;) {
      options.signal.throwIfAborted();
      const { state } = await client.sandbox(id);
      options.signal.throwIfAborted();
      if (READY_STATES.has(state)) return machine;
      if (FAILED_STATES.has(state) || Date.now() > deadline)
        throw new Error(`Boat machine ${id} did not become ready (state ${state}).`);
      await sleep(POLL_MS);
    }
  } catch (error) {
    await deleteMachine(machine);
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
): Promise<void> {
  const found = await client.list({ start }).catch((error: unknown) => {
    // -- The failed create still throws; a failed search is logged, and Boat's time limit ends such a machine.
    log(`Looking for a machine the failed start may have left failed: ${String(error)}.`);
    return [];
  });
  for (const { id, labels } of found) {
    if (labels?.start !== start) continue;
    log(`Boat started machine ${id}, though its answer was lost; it is deleted.`);
    await deleteMachine({ id, client, log });
  }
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
  const processId = await client.start(id, `bash -lc ${shellQuote(script)}`);
  const offsets = { stdout: 0, stderr: 0 };
  let failures = 0;
  // The output's end, where the done line appears, and the reads since it did.
  let tail = '';
  let done: { exitCode: number; reads: number } | undefined;
  for (;;) {
    if (signal?.aborted) {
      await client.stop(id, processId).catch((error: unknown) => {
        // -- Stop failure is logged before the interrupted run still throws below.
        machine.log(`Stopping the command on ${id} failed: ${String(error)}.`);
      });
      throw new Error('The run was interrupted.');
    }
    let status;
    try {
      status = await client.status(id, processId, offsets);
      failures = 0;
    } catch (error) {
      // A status read can fail on a network blip; the command keeps running on the machine.
      if (++failures >= 15) throw error;
      await sleep(machine.pollMs ?? POLL_MS);
      continue;
    }
    if (status.stdout) write.stdout(status.stdout);
    if (status.stderr) write.stderr(status.stderr);
    tail = (tail + status.stdout).slice(-4_096);
    const announced = done ? undefined : DONE_LINE.exec(tail);
    if (announced) done = { exitCode: Number(announced[1]), reads: 0 };
    if (done && status.running && ++done.reads > DONE_READS) {
      machine.log(
        `The script on ${id} printed its last line ${DONE_READS} reads ago, but Boat still reports it running; it is stopped, and the run goes on with exit ${done.exitCode}.`,
      );
      await client.stop(id, processId).catch((error: unknown) => {
        // -- The script already ended its work; a failed stop leaves a process the machine's deletion ends.
        machine.log(`Stopping the command on ${id} failed: ${String(error)}.`);
      });
      return { exitCode: done.exitCode, oomKilled: false };
    }
    offsets.stdout = status.stdoutNextOffset ?? offsets.stdout + Buffer.byteLength(status.stdout);
    offsets.stderr = status.stderrNextOffset ?? offsets.stderr + Buffer.byteLength(status.stderr);
    if (status.more) continue;
    if (status.status === 'lost') throw new Error(`Boat lost the command on machine ${id}.`);
    if (!status.running) return { exitCode: status.exitCode ?? 1, oomKilled: status.oomKilled ?? false };
    await sleep(machine.pollMs ?? POLL_MS);
  }
}

/** The machine's cost so far, or undefined when Boat does not answer. */
export async function machineUsage(machine: Machine): Promise<BoatUsage | undefined> {
  const usage = await machine.client
    .usage(machine.id)
    .catch(
      () => /* -- Usage is optional cost reporting and cannot turn a failed verification into a pass. */ null,
    );
  return usage ?? undefined;
}

/**
 * Returns true if Boat confirms deletion within `confirmMs` by no longer listing the machine. A failure is
 * logged, never thrown. Boat's 202 already accepts the deletion as irreversible, so a run that
 * waits for its user confirms only briefly.
 * An organization key may not read the deletion operation (403 api_key_org_forbidden), so a 404
 * on the sandbox confirms the deletion: Boat removes it from every read once the operation exists.
 */
export async function deleteMachine(machine: Machine, confirmMs = DELETION_WAIT_MS): Promise<boolean> {
  const { client, id, log } = machine;
  try {
    await client.delete(id);
    const deadline = Date.now() + confirmMs;
    for (;;) {
      try {
        const { state } = await client.sandbox(id);
        if (Date.now() > deadline) {
          log(
            `Boat accepted the deletion of machine ${id}, still listed (${state}), and purges it in the background.`,
          );
          return false;
        }
      } catch (error) {
        // -- A 404 confirms the machine was already deleted; all other errors propagate.
        if (error instanceof BoatError && error.status === 404) return true;
        throw error;
      }
      await sleep(POLL_MS);
    }
  } catch (error) {
    // -- Deletion failure is logged and the machine's configured auto-stop bounds its lifetime.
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
