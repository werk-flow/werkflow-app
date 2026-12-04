// The collector's reads of GitHub, through `gh api`. Reads only: the collector never writes to
// GitHub. Every list is read to its last page; the pull-request list stops at the first page past
// the window and fails rather than stop early at its page cap.
import { z } from '@/lib/zod';

import type { ReviewBody, ReviewComment } from './vendor-findings';

export type ClosedPull = {
  number: number;
  state: 'merged' | 'closed';
  body: string;
  url: string;
};

type IssueComment = { author: string; body: string; createdAt: string };

type RateBudget = { remaining: number; resetsAt: string };

/** What the collector reads; the tests give it a fake. */
export type ReviewSourceReader = {
  closedPulls(since: Date, until: Date): Promise<ClosedPull[]>;
  reviewComments(pr: number): Promise<ReviewComment[]>;
  reviews(pr: number): Promise<ReviewBody[]>;
  issueComments(pr: number): Promise<IssueComment[]>;
  /** Thread resolution by the id of each thread's first comment. */
  resolvedRoots(pr: number): Promise<Map<number, boolean>>;
  restBudget(): Promise<RateBudget>;
};

const login = z.object({ login: z.string() }).nullable();
const authorOf = (user: z.infer<typeof login>): string => user?.login ?? 'ghost';

const pullSchema = z.object({
  number: z.number(),
  merged_at: z.string().nullable(),
  closed_at: z.string().nullable(),
  updated_at: z.string(),
  body: z.string().nullable(),
  html_url: z.string(),
});
const reviewCommentSchema = z.object({
  id: z.number(),
  in_reply_to_id: z.number().optional(),
  user: login,
  body: z.string(),
  path: z.string().nullable().optional(),
  line: z.number().nullable().optional(),
  original_line: z.number().nullable().optional(),
  html_url: z.string(),
  created_at: z.string(),
});
const reviewSchema = z.object({
  id: z.number(),
  user: login,
  body: z.string().nullable(),
  html_url: z.string(),
});
const issueCommentSchema = z.object({ user: login, body: z.string().nullable(), created_at: z.string() });
const threadPageSchema = z.object({
  data: z.object({
    repository: z.object({
      pullRequest: z.object({
        reviewThreads: z.object({
          nodes: z.array(
            z.object({
              isResolved: z.boolean(),
              comments: z.object({ nodes: z.array(z.object({ databaseId: z.number().nullable() })) }),
            }),
          ),
        }),
      }),
    }),
  }),
});
const rateSchema = z.object({
  resources: z.object({ core: z.object({ remaining: z.number(), reset: z.number() }) }),
});

const THREADS_QUERY = `query($owner: String!, $name: String!, $number: Int!, $endCursor: String) {
  repository(owner: $owner, name: $name) { pullRequest(number: $number) {
    reviewThreads(first: 100, after: $endCursor) {
      pageInfo { hasNextPage endCursor }
      nodes { isResolved comments(first: 1) { nodes { databaseId } } }
    } } } }`;

/** The pull-request list's page cap: 50 pages of 100 closed PRs updated inside the window. */
const PULL_PAGE_CAP = 50;

class GitHubReadError extends Error {}

async function gh(args: readonly string[]): Promise<unknown> {
  const child = Bun.spawn(['gh', 'api', ...args], { stdout: 'pipe', stderr: 'pipe' });
  const [stdout, stderr, status] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  // The path names the call; gh's own message says why. Neither holds review text.
  if (status !== 0) throw new GitHubReadError(`gh api ${args[0] ?? ''} failed (${status}): ${stderr.trim()}`);
  const parsed: unknown = JSON.parse(stdout);
  return parsed;
}

type GhRunner = (args: readonly string[]) => Promise<unknown>;

/** Every page of a REST list, flattened. */
async function allPages<Item>(run: GhRunner, path: string, item: z.ZodType<Item>): Promise<Item[]> {
  return z
    .array(z.array(item))
    .parse(await run(['--paginate', '--slurp', path]))
    .flat();
}

/**
 * The PRs closed inside the window, from the closed list sorted by last update. A PR closed inside
 * the window was updated inside it or later, so the first page that ends before the window is the
 * last one read. A PR updated during the scan moves to page 1 and shifts the rest, so a number read
 * twice means a skipped one: the scan starts again. Fails past the page cap or the third shift.
 */
async function readClosedPulls(
  fetchPage: (page: number) => Promise<unknown>,
  since: Date,
  until: Date,
): Promise<ClosedPull[]> {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const seen = new Map<number, ClosedPull | null>();
    let shifted = false;
    for (let page = 1; page <= PULL_PAGE_CAP && !shifted; page += 1) {
      const items = z.array(pullSchema).parse(await fetchPage(page));
      shifted = items.some((pull) => seen.has(pull.number));
      for (const pull of items) {
        const closedAt = pull.closed_at ? new Date(pull.closed_at) : null;
        const inside = closedAt !== null && closedAt >= since && closedAt < until;
        const state = pull.merged_at ? 'merged' : 'closed';
        seen.set(
          pull.number,
          inside ? { number: pull.number, state, body: pull.body ?? '', url: pull.html_url } : null,
        );
      }
      const last = items.at(-1);
      if (!shifted && (!last || new Date(last.updated_at) < since))
        return [...seen.values()].filter((pull) => pull !== null);
    }
    if (!shifted)
      throw new GitHubReadError(
        `More than ${PULL_PAGE_CAP * 100} closed PRs were updated since ${since.toISOString()}; shorten the window`,
      );
  }
  throw new GitHubReadError('The closed PR list moved during three scans; run again');
}

/** A reader of one repository, `owner/name`, through `gh api`; a test passes its own runner. */
export function ghReader(repository: string, run: GhRunner = gh): ReviewSourceReader {
  const [owner = '', name = ''] = repository.split('/');
  const base = `repos/${repository}`;
  return {
    closedPulls: (since, until) =>
      readClosedPulls(
        (page) => run([`${base}/pulls?state=closed&sort=updated&direction=desc&per_page=100&page=${page}`]),
        since,
        until,
      ),
    async reviewComments(pr) {
      const comments = await allPages(run, `${base}/pulls/${pr}/comments?per_page=100`, reviewCommentSchema);
      return comments.map((comment) => ({
        id: comment.id,
        inReplyToId: comment.in_reply_to_id ?? null,
        author: authorOf(comment.user),
        body: comment.body,
        path: comment.path ?? null,
        line: comment.line ?? comment.original_line ?? null,
        url: comment.html_url,
        createdAt: comment.created_at,
      }));
    },
    async reviews(pr) {
      const reviews = await allPages(run, `${base}/pulls/${pr}/reviews?per_page=100`, reviewSchema);
      return reviews.map((review) => ({
        id: review.id,
        author: authorOf(review.user),
        body: review.body ?? '',
        url: review.html_url,
      }));
    },
    async issueComments(pr) {
      const comments = await allPages(run, `${base}/issues/${pr}/comments?per_page=100`, issueCommentSchema);
      return comments.map((comment) => ({
        author: authorOf(comment.user),
        body: comment.body ?? '',
        createdAt: comment.created_at,
      }));
    },
    async resolvedRoots(pr) {
      const pages = z
        .array(threadPageSchema)
        .parse(
          await run([
            'graphql',
            '--paginate',
            '--slurp',
            '-f',
            `query=${THREADS_QUERY}`,
            '-F',
            `owner=${owner}`,
            '-F',
            `name=${name}`,
            '-F',
            `number=${pr}`,
          ]),
        );
      const roots = new Map<number, boolean>();
      for (const page of pages)
        for (const thread of page.data.repository.pullRequest.reviewThreads.nodes) {
          const rootId = thread.comments.nodes[0]?.databaseId;
          if (rootId) roots.set(rootId, thread.isResolved);
        }
      return roots;
    },
    async restBudget() {
      const { core } = rateSchema.parse(await run(['rate_limit'])).resources;
      return { remaining: core.remaining, resetsAt: new Date(core.reset * 1000).toISOString() };
    },
  };
}
