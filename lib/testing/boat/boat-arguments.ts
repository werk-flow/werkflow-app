/**
 * A Boat machine's 8 cores and 16 GB ran four groups at once as reliably as one, in under half the
 * time. `runLife` (run-machine.ts) estimates a plan's time at this count: measure its pace again with it.
 */
export const BOAT_MACHINE_JOBS = 4;

/**
 * The arguments a Boat run passes to `test:verify`: the machine reads none of the workstation's
 * environment, so a `WERKFLOW_VERIFY_JOBS` count travels as `--jobs`, unless the command names one.
 */
export function boatArguments(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): readonly string[] {
  const jobs = env.WERKFLOW_VERIFY_JOBS;
  return jobs === undefined || args.includes('--jobs') ? args : [...args, '--jobs', jobs];
}
