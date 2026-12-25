import { z } from 'zod';
import { CI_DAG } from './dag';

const jobPages = z.array(
  z.object({
    jobs: z.array(z.object({ name: z.string(), status: z.string(), conclusion: z.string().nullable() })),
  }),
);

/**
 * Why this run's browser shards can no longer start, or undefined to keep holding. It reads the
 * run attempt's jobs on the Actions API: a Fast that concluded with anything but success, or a Lint
 * that failed, ends the hold, so `Check` reports at once instead of after the window
 * (werk-flow/werkflow-planning#842). A skipped Lint reused a pass, so the shards still start.
 * Plan needs no read: the hold runs only after Plan passed. A job still queued or running, a pass,
 * an unreadable answer, or a job found other than exactly once keeps holding: when in doubt, no
 * browser group starts inside the window. A caller's run names the job `<calling job> / Fast`.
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
  for (const { name, starting } of [
    { name: CI_DAG.fast.name, starting: ['success'] },
    { name: CI_DAG.lint.name, starting: ['success', 'skipped'] },
  ]) {
    const matches = jobs.filter((job) => job.name === name || job.name.endsWith(` / ${name}`));
    const needed = matches.length === 1 ? matches[0] : undefined;
    if (needed?.status === 'completed' && needed.conclusion !== null && !starting.includes(needed.conclusion))
      return `${needed.name} ended ${needed.conclusion}, so no browser shard of this run can start.`;
  }
  return undefined;
}
