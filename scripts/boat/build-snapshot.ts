// Builds the saved Boat snapshot that every verification machine starts from
// (docs/technical/boat-verification.md): `bun run boat:snapshot`. It runs the steps of
// scripts/boat/prepare-snapshot.sh at the commit `origin/main` names, each on a machine of its own.
// The prepared machine is saved under a trial name first, and under SNAPSHOT_NAME only once a
// machine from that trial has started its stack. A failure before that keeps the previous snapshot.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { boatClient, fileDeadline } from '../../lib/testing/boat/boat-api';
import { boatBudget } from '../../lib/testing/boat/boat-budget';
import { readBoatKey } from '../../lib/testing/boat/boat-key';
import type { Machine } from '../../lib/testing/boat/boat-machine';
import { createMachine, runScript } from '../../lib/testing/boat/boat-machine';
import { withMachine } from '../../lib/testing/boat/run-machine';
import { withTestSession } from '../../lib/testing/local-stack/test-session';
import { SNAPSHOT_NAME } from '../../lib/testing/boat/verify-on-boat';

type Step = 'images' | 'machine' | 'trial';

const repository = resolve(import.meta.dir, '../..');
const log = (line: string) => console.log(`[boat:snapshot] ${line}`);

if (process.argv.length > 2)
  throw new Error('boat:snapshot takes no arguments: it rebuilds the saved snapshot on rented machines.');
const reading = readBoatKey();
if (reading.kind !== 'usable')
  throw new Error(reading.kind === 'absent' ? 'No Boat key on this workstation.' : reading.reason);
const client = boatClient(reading.key, boatBudget('other'));
const seedCommit = execFileSync('git', ['rev-parse', 'origin/main'], {
  cwd: repository,
  encoding: 'utf8',
}).trim();
const bunVersion = '1.4.4';

await withTestSession(async (signal) => {
  const images = await onMachine('images', undefined, signal, async (machine) => {
    await prepare(machine, 'images', signal);
    const folder = mkdtempSync(join(tmpdir(), 'boat-snapshot-'));
    try {
      const list = join(folder, 'stack-images.txt');
      await client.download(machine.id, '/home/user/stack-images.txt', list, fileDeadline(signal));
      return readFileSync(list);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
  await onMachine('machine', undefined, signal, async (machine) => {
    await client.upload(machine.id, '/home/user/stack-images.txt', images, fileDeadline(signal));
    await prepare(machine, 'machine', signal);
    const trial = `${SNAPSHOT_NAME}-trial`;
    await save(machine, trial, signal);
    await onMachine('trial', trial, signal, (copy) => prepare(copy, 'trial', signal, machine.id));
    await save(machine, SNAPSHOT_NAME, signal);
  });
});

/** Runs `work` on a fresh machine of the step. */
async function onMachine<T>(
  step: Step,
  from: string | undefined,
  signal: AbortSignal,
  work: (machine: Machine) => Promise<T>,
): Promise<T> {
  const machine = await createMachine(client, {
    signal,
    from,
    name: `${SNAPSHOT_NAME}-build-${step}`,
    ttlSeconds: 7_200,
    purpose: step === 'machine' ? 'snapshot' : 'run',
    log,
  });
  log(`${step}: machine ${machine.id} ready`);
  return withMachine(machine, signal, () => work(machine));
}

/** Runs one step. `builtOn` is the machine the snapshot was saved from; a trial checks it came from there. */
async function prepare(
  machine: Machine,
  step: Step,
  signal: AbortSignal,
  builtOn = machine.id,
): Promise<void> {
  const upload = (name: string, bytes: Uint8Array) =>
    client.upload(machine.id, `/home/user/${name}`, bytes, fileDeadline(signal));
  await upload('prepare-snapshot.sh', readFileSync(resolve(repository, 'scripts/boat/prepare-snapshot.sh')));
  const started = Date.now();
  const write = {
    stdout: (text: string) => process.stdout.write(text),
    stderr: (text: string) => process.stderr.write(text),
  };
  const command = `bash ~/prepare-snapshot.sh ${step} ${builtOn} ${seedCommit} ${bunVersion}`;
  const result = await runScript(machine, command, write, signal);
  log(`${step}: took ${((Date.now() - started) / 1000).toFixed(0)} s, exit ${result.exitCode}`);
  if (result.exitCode !== 0) throw new Error(`The step "${step}" failed; the old snapshot stays.`);
}

async function save(machine: Machine, name: string, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  await client.saveSnapshot(machine.id, name);
  const saving = Date.now();
  for (;;) {
    signal.throwIfAborted();
    const status = await client.snapshotStatus(name);
    if (status === 'ready') break;
    if (status === 'failed') throw new Error(`Boat failed to save ${name}; its last good state stays.`);
    if (Date.now() - saving > 1_800_000) throw new Error(`${name} did not become ready in 30 min.`);
    await new Promise((done) => setTimeout(done, 5_000));
  }
  log(`saved ${name} in ${((Date.now() - saving) / 1000).toFixed(0)} s`);
}
