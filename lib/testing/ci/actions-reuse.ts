import { z } from 'zod';

const runPages = z.array(
  z.object({
    workflow_runs: z.array(
      z.object({
        head_sha: z.string(),
        status: z.string(),
        conclusion: z.string().nullable(),
        html_url: z.string(),
      }),
    ),
  }),
);

/** Read all queue-run pages of one commit before choosing its newest result. */
export function actionsPassedTree(
  repository: string,
  commit: string,
  read: (args: readonly string[]) => string | undefined,
): string | undefined {
  const body = read([
    'api',
    '--paginate',
    '--slurp',
    `repos/${repository}/actions/workflows/ci.yml/runs?event=merge_group&head_sha=${encodeURIComponent(commit)}&per_page=100`,
  ]);
  if (body === undefined) return undefined;
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    // -- Invalid evidence grants no reuse; the push runs its jobs.
    return undefined;
  }
  const pages = runPages.safeParse(raw);
  if (!pages.success) return undefined;
  const newest = pages.data.flatMap((page) => page.workflow_runs).find((run) => run.head_sha === commit);
  return newest?.status === 'completed' && newest.conclusion === 'success' ? newest.html_url : undefined;
}
