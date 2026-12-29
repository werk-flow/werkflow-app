/**
 * A Boat machine's 8 cores and 16 GB ran four groups at once as reliably as one, in under half the
 * time. `runLife` (run-machine.ts) estimates a plan's time at this count: measure its pace again with it.
 */
export const BOAT_MACHINE_JOBS = 4;

/** Only the workstation planner sees this option. The machine runs normal test:verify. */
export const BOAT_SQL_ONLY = '--boat-sql-only';

/** Refuse local routes and priority overrides before the verifier asks for a key. */
export function checkBoatSqlEnvironment(env: Readonly<Record<string, string | undefined>>): void {
  for (const name of ['WERKFLOW_VERIFY_LOCAL', 'WERKFLOW_BOAT_MACHINE', 'CI', 'WERKFLOW_BOAT_ALERT']) {
    const value = env[name];
    if (value && value !== '0' && value !== 'false')
      throw new Error(`${BOAT_SQL_ONLY} cannot run with ${name} set. No local fallback.`);
  }
}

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
