import { z } from 'zod';

const jobPages = z.array(
  z.object({
    jobs: z.array(z.object({ name: z.string(), status: z.string(), conclusion: z.string().nullable() })),
  }),
);

/**
 * The jobs before the hold that a Browser shard needs to pass (ci.yml's `browser` job), by their
 * names in ci.yml. A caller's run names them `<calling job> / <name>`.
 */
const SHARD_PREREQUISITES = ['Plan', 'Fast'] as const;

/**
 * Why this run's browser shards can no longer start, or undefined to keep holding. It reads the
 * run attempt's jobs on the Actions API: a Plan or Fast that concluded with anything but success
 * ends the hold, so `Check` reports at once instead of after the window (werk-flow/werkflow-planning#842).
 * A job still queued or running, a pass, an unreadable answer, or a name found other than exactly
 * once keeps holding: when in doubt, no browser group starts inside the window.
 */
export function heldShardsUnreachable(
  run: { repository: string; id: string; attempt: string },
  read: (args: readonly string[]) => string | undefined,
): string | undefined {
  const body = read([
    'api',
    '--paginate',
    '--slurp',
    `repos/${run.repository}/actions/runs/${run.id}/attempts/${run.attempt}/jobs?per_page=100`,
  ]);
  if (body === undefined) return undefined;
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    // -- An unreadable answer keeps the hold.
    return undefined;
  }
  const pages = jobPages.safeParse(raw);
  if (!pages.success) return undefined;
  const jobs = pages.data.flatMap((page) => page.jobs);
  for (const name of SHARD_PREREQUISITES) {
    const matches = jobs.filter((job) => job.name === name || job.name.endsWith(` / ${name}`));
    const job = matches.length === 1 ? matches[0] : undefined;
    if (job?.status === 'completed' && job.conclusion !== null && job.conclusion !== 'success')
      return `${job.name} ended ${job.conclusion}, so no browser shard of this run can start.`;
  }
  return undefined;
}
