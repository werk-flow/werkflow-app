import { randomUUID } from 'node:crypto';

import { type BoatClient, type BoatUsage, BoatError, FAILED_STATES, READY_STATES } from './boat-api';
import { BoatBudgetRefusal } from './boat-budget';

// One short-lived Boat machine: created, used and deleted with its deletion confirmed, or wiped and
// kept for the next run in its checkout (machine-reuse.ts).

const POLL_MS = 2_000;
/**
 * A script's last line, `[boat] done, exit <code>`, says it ended. Boat has kept reporting such a
 * command as running for 50 minutes after it ended, on a billed machine, so this many reads after
 * the line the run stops the command and goes on with that exit code.
 */
const DONE_LINE = /^\[boat\] done, exit (\d+)\n/m;
const DONE_READS = 30;
/** remote-verify.sh's failure record precedes packing and never starts the done countdown. */
const VERIFY_FAILURE = /^\{"werkflowVerifyExit":([1-9]\d*)\}\n/m;
/** A deletion is asynchronous; Boat usually completes it in seconds, rarely in minutes. */
const DELETION_WAIT_MS = 120_000;

const sleep = (milliseconds: number) => new Promise((done) => setTimeout(done, milliseconds));

export type MachineOptions = {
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
  log: (line: string) => void;
  /** An interruption stops the wait for readiness; the machine is then deleted. */
  signal?: AbortSignal;
};

export type Machine = {
  id: string;
  client: BoatClient;
  log: (line: string) => void;
  /** How often a run reads the command's status; a test's stand-in shortens it. */
  pollMs?: number;
  /** The checkout whose runs the machine serves: each run's cost is recorded there (boat-runs.ts). */
  repository?: string;
};

/** Creates a large, credential-free machine and waits until it accepts commands. */
export async function createMachine(client: BoatClient, options: MachineOptions): Promise<Machine> {
  // The start's idempotency key is also its label, so a start whose answer was lost can be found.
  const start = randomUUID().replaceAll('-', '');
  const id = await client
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
    )
    .catch(async (error: unknown) => {
      if (!(error instanceof BoatBudgetRefusal)) await deleteLostStart(client, start, options.log);
      throw error;
    });
  const machine = { id, client, log: options.log };
  try {
    const deadline = Date.now() + 300_000;
    for (;;) {
      options.signal?.throwIfAborted();
      const { state } = await client.sandbox(id);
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

type ScriptResult = { exitCode: number; oomKilled: boolean; packing?: true };

/** Streams a script's output until exit. A known failure survives a lost output stream. */
export async function runScript(
  machine: Machine,
  script: string,
  write: { stdout: (text: string) => void; stderr: (text: string) => void },
  signal?: AbortSignal,
): Promise<ScriptResult> {
  const { client, id } = machine;
  const processId = await client.start(id, `bash -lc ${shellQuote(script)}`);
  const offsets = { stdout: 0, stderr: 0 };
  let failures = 0;
  // The output's end, where the done line appears, and the reads since it did.
  let tail = '';
  let done: { exitCode: number; reads: number } | undefined;
  let failed: ScriptResult | undefined;
  function lostOutput(error: unknown) {
    if (!failed) throw error;
    machine.log(`Lost the remaining output on ${id} after exit ${failed.exitCode}: ${String(error)}.`);
    return failed;
  }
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
      if (++failures >= 15) return lostOutput(error);
      await sleep(machine.pollMs ?? POLL_MS);
      continue;
    }
    if (status.stdout) write.stdout(status.stdout);
    if (status.stderr) write.stderr(status.stderr);
    const output = tail + status.stdout;
    tail = output.slice(-4_096);
    const announced = done ? undefined : DONE_LINE.exec(output);
    if (announced) done = { exitCode: Number(announced[1]), reads: 0 };
    const exitCode = (status.status === 'exited' ? status.exitCode : null) ?? done?.exitCode;
    if (exitCode) failed = { exitCode, oomKilled: status.oomKilled ?? false };
    else if (!failed) {
      const record = VERIFY_FAILURE.exec(output);
      if (record) failed = { exitCode: Number(record[1]), oomKilled: false, packing: true };
    }
    if (done && status.running && ++done.reads > DONE_READS) {
      machine.log(
        `The script on ${id} printed its last line ${DONE_READS} reads ago, but Boat still reports it running; it is stopped, and the run goes on with exit ${done.exitCode}.`,
      );
      await client.stop(id, processId).catch((error: unknown) => {
        // -- The script already ended its work; a failed stop leaves a process the machine's deletion or wipe ends.
        machine.log(`Stopping the command on ${id} failed: ${String(error)}.`);
      });
      return { exitCode: done.exitCode, oomKilled: false };
    }
    offsets.stdout = status.stdoutNextOffset ?? offsets.stdout + Buffer.byteLength(status.stdout);
    offsets.stderr = status.stderrNextOffset ?? offsets.stderr + Buffer.byteLength(status.stderr);
    if (status.more) continue;
    if (status.status === 'lost') return lostOutput(new Error(`Boat lost the command on machine ${id}.`));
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
 * Deletes the machine and waits up to `confirmMs` until Boat no longer knows it; a failure is
 * logged, never thrown. Boat's 202 already accepts the deletion as irreversible, so a run that
 * waits for its user confirms only briefly.
 * An organization key may not read the deletion operation (403 api_key_org_forbidden), so a 404
 * on the sandbox confirms the deletion: Boat removes it from every read once the operation exists.
 */
export async function deleteMachine(machine: Machine, confirmMs = DELETION_WAIT_MS): Promise<void> {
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
          return;
        }
      } catch (error) {
        // -- A 404 confirms the machine was already deleted; all other errors propagate.
        if (error instanceof BoatError && error.status === 404) return;
        throw error;
      }
      await sleep(POLL_MS);
    }
  } catch (error) {
    // -- Deletion failure is logged and the machine's configured auto-stop bounds its lifetime.
    log(
      `Deleting Boat machine ${id} failed: ${error instanceof Error ? error.message : String(error)}. Its auto-stop erases it.`,
    );
  }
}

/** A string as one single-quoted shell word. */
export function shellQuote(text: string): string {
  return `'${text.replaceAll("'", `'\\''`)}'`;
}
