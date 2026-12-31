import { createHash } from 'node:crypto';

import { z } from '../../zod';

// How fast the Boat machine of a run was, to find out why one `large` machine takes twice as long as
// another for the same groups (werk-flow/werkflow-planning#1126). It measures and gates nothing.

/** What the machine's counters say at one moment. */
export const machineReadingSchema = z.object({
  model: z.string(),
  cores: z.number(),
  /** Milliseconds one core took for a fixed hash, taken before the run loads the machine. */
  probeMs: z.number(),
  /** The first line of /proc/stat: ticks since boot, by what the processors did. */
  ticks: z.array(z.number()),
});
type MachineReading = z.infer<typeof machineReadingSchema>;

/** Hashes 64 MiB on one core, the same work on every machine. */
export function probe(): number {
  const block = Buffer.alloc(1024 * 1024);
  const hash = createHash('sha256');
  const started = performance.now();
  for (let index = 0; index < 64; index++) hash.update(block);
  hash.digest();
  return Math.round(performance.now() - started);
}

/**
 * The readings a machine took before its checkout, one a line of `output`, in `seconds` together. A
 * check that failed keeps the readings it printed and says how it ended. `timeout` answers 124 for a
 * command it stopped, 137 when it had to kill it.
 */
export function earlyReadings(output: string, exitCode: number, seconds: number) {
  const readings = output
    .split('\n')
    .filter((line) => /^\d+$/.test(line))
    .map(Number);
  const ended = [124, 137].includes(exitCode) ? 'stopped, ' : '';
  const error = exitCode !== 0 ? `${ended}exit ${exitCode}` : readings.length ? null : 'no reading';
  return { probesMs: readings, seconds, error };
}

/** The seconds of each setup step, from the lines `<step><tab><seconds>` of remote-verify.sh. */
export function setupSeconds(steps: string): Record<string, number> {
  return Object.fromEntries(
    [...steps.matchAll(/^(.+)\t(\d+)$/gm)].map(([, step = '', seconds]) => [step, Number(seconds)]),
  );
}

/** The reading of a machine from its `/proc/cpuinfo` and `/proc/stat`. */
export function machineReading(cpuinfo: string, stat: string, probeMs: number): MachineReading {
  return {
    model: /^model name\s*:\s*(.+)$/m.exec(cpuinfo)?.[1]?.trim() ?? 'unknown',
    cores: cpuinfo.match(/^processor\s*:/gm)?.length ?? 0,
    probeMs,
    ticks: (/^cpu +(.+)$/m.exec(stat)?.[1] ?? '').split(' ').map(Number),
  };
}

/**
 * The share of processor time between two readings that was busy, waited for the disk, and was taken
 * by the host for other machines (steal), in percent. The load is the mean of `loads`.
 */
export function machineSpeed(before: MachineReading, after: MachineReading, loads: readonly number[]) {
  // user, nice, system, idle, iowait, irq, softirq, steal; guest time is already part of user.
  const spent = Array.from(
    { length: 8 },
    (_, index) => (after.ticks[index] ?? 0) - (before.ticks[index] ?? 0),
  );
  const total = spent.reduce((sum, ticks) => sum + ticks, 0);
  const percent = (ticks = 0) => (total > 0 ? Math.round((1000 * ticks) / total) / 10 : 0);
  const [, , , idle = 0, waiting = 0, , , stolen = 0] = spent;
  return {
    model: before.model,
    cores: before.cores,
    probeMs: before.probeMs,
    busyPercent: percent(total - idle - waiting - stolen),
    diskWaitPercent: percent(waiting),
    stealPercent: percent(stolen),
    meanLoad: loads.length
      ? Math.round((10 * loads.reduce((sum, load) => sum + load, 0)) / loads.length) / 10
      : 0,
  };
}
