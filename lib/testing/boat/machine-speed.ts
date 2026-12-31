import { z } from '../../zod';

// How fast the Boat machine of a run was, to find out why one `large` machine takes twice as long as
// another for the same groups (werk-flow/werkflow-planning#1126). The reading before the checkout also
// decides whether the run swaps its machine once (start-check.ts). No reading fails a run.

/**
 * A machine that takes longer for the fixed hash is slow. Of 253 runs from 2026-12-20 to 30, 43 % of
 * those over this limit took more than 1.25 times the usual time, and 9 % of the others.
 */
const SLOW_PROBE_MS = 32;

/** Whether a reading of machine-probe.ts says slow. A machine without a reading does not count as slow. */
export function isSlow(probeMs: number | null): boolean {
  return probeMs !== null && probeMs > SLOW_PROBE_MS;
}

/** The readings a run took before its checkout, in order, each with what the run did then. */
export const startChecksSchema = z.array(
  z.object({
    /** Null when the check gave no reading. */
    probeMs: z.number().nullable(),
    outcome: z.enum(['kept', 'swapped', 'swap failed']),
  }),
);
export type StartCheck = z.infer<typeof startChecksSchema>[number];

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
