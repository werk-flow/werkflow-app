import { z } from 'zod';

// Which pull request each commit of a merge-queue run belongs to, with its labels, for the growth
// approval of shrink-only lists (scripts/ci/prepare.ts, approval). Only GitHub's own records bind a commit to a PR: the merge
// queue's entries while they run, and the PR GitHub merged as that commit once it landed. A commit
// subject proves nothing, because its author writes it.

/** A commit's PR, and that PR's labels, among them the owner's growth approvals. */
export type Binding = { pr: number; labels: readonly string[] };

type Unreadable = { unreadable: string };

/** Each queue entry's head commit and PR; one query per run, so the answer must be whole. */
const QUEUE_QUERY = `query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    mergeQueue(branch: "main") {
      entries(first: 100) {
        totalCount
        nodes { headCommit { oid } pullRequest { number labels(first: 100) { totalCount nodes { name } } } }
      }
    }
  }
}`;

const labelsSchema = z.object({
  totalCount: z.number().int(),
  nodes: z.array(z.object({ name: z.string() })),
});

const queueSchema = z.object({
  data: z.object({
    repository: z.object({
      mergeQueue: z
        .object({
          entries: z.object({
            totalCount: z.number().int(),
            nodes: z.array(
              z.object({
                headCommit: z.object({ oid: z.string() }).nullable(),
                pullRequest: z
                  .object({ number: z.number().int().positive(), labels: labelsSchema })
                  .nullable(),
              }),
            ),
          }),
        })
        .nullable(),
    }),
  }),
});

const landedSchema = z.array(
  z.object({
    number: z.number().int().positive(),
    merge_commit_sha: z.string().nullable(),
    merged_at: z.string().nullable(),
    labels: z.array(z.object({ name: z.string() })),
  }),
);

function parsedJson(text: string): unknown {
  try {
    const value: unknown = JSON.parse(text);
    return value;
  } catch {
    // -- The caller refuses an undefined payload instead of granting list-growth approval.
    return undefined;
  }
}

/** The PR of each running queue entry by its head commit, or why the answer is not whole. */
function queueBindings(answer: string): Map<string, Binding> | Unreadable {
  const parsed = queueSchema.safeParse(parsedJson(answer));
  if (!parsed.success) return { unreadable: 'The merge queue answer has an unexpected shape.' };
  const bindings = new Map<string, Binding>();
  const entries = parsed.data.data.repository.mergeQueue?.entries;
  if (!entries) return bindings;
  if (entries.totalCount > entries.nodes.length)
    return {
      unreadable: `The merge queue holds ${entries.totalCount} entries; one query reads ${entries.nodes.length}.`,
    };
  for (const { headCommit, pullRequest } of entries.nodes) {
    if (!headCommit || !pullRequest) continue;
    if (pullRequest.labels.totalCount > pullRequest.labels.nodes.length)
      return { unreadable: `The labels of #${pullRequest.number} do not fit one query.` };
    bindings.set(headCommit.oid, {
      pr: pullRequest.number,
      labels: pullRequest.labels.nodes.map((label) => label.name),
    });
  }
  return bindings;
}

/** The PR GitHub merged as exactly `commit`, a queue entry that landed during the run; undefined for none. */
function landedBinding(answer: string, commit: string): Binding | undefined | Unreadable {
  const parsed = landedSchema.safeParse(parsedJson(answer));
  if (!parsed.success) return { unreadable: `The pull requests of ${commit} have an unexpected shape.` };
  const landed = parsed.data.find((pull) => pull.merged_at !== null && pull.merge_commit_sha === commit);
  return (
    landed && {
      pr: landed.number,
      labels: landed.labels.map((label) => label.name),
    }
  );
}

type QueueCommit = { head: string; base: string };

/** Read the linear squash range above the caller's base, newest first. */
export function readQueueRange(
  base: string,
  read: (...args: string[]) => string | undefined,
): QueueCommit[] | Unreadable {
  const revList = read('rev-list', '--parents', '--topo-order', `${base}..HEAD`);
  if (revList === undefined) return { unreadable: 'The queue commits cannot be read.' };
  const rows = revList
    .split('\n')
    .filter(Boolean)
    .map((row) => row.split(' '));
  const commits: QueueCommit[] = [];
  for (const [index, [head = '', ...parents]] of rows.entries()) {
    const below = rows[index + 1]?.[0] ?? base;
    if (parents.length !== 1 || parents[0] !== below)
      return {
        unreadable: `${head} has the parents ${parents.join(', ') || 'none'}; the queue's line needs ${below} alone.`,
      };
    commits.push({ head, base: below });
  }
  return commits;
}

/** GitHub's read-only API, including its pagination options. */
export type GitHubRead = (...args: string[]) => string | undefined;

/** A single read of GitHub's queue for both approval gates. */
export function readQueueBindings(repository: string, read: GitHubRead): Map<string, Binding> | Unreadable {
  const [owner = '', name = ''] = repository.split('/');
  const answer = read('graphql', '-f', `query=${QUEUE_QUERY}`, '-f', `owner=${owner}`, '-f', `name=${name}`);
  return answer === undefined ? { unreadable: 'The merge queue cannot be read.' } : queueBindings(answer);
}

/** A run may outlast its queue row. Only the exact landed commit supplies its replacement. */
export function readCommitBinding(
  repository: string,
  commit: string,
  queue: ReadonlyMap<string, Binding>,
  read: GitHubRead,
): Binding | Unreadable | undefined {
  const held = queue.get(commit);
  if (held) return held;
  const answer = read(`repos/${repository}/commits/${commit}/pulls`);
  if (answer === undefined) return { unreadable: `The pull requests of ${commit} cannot be read.` };
  return landedBinding(answer, commit);
}

const labelEventSchema = z.object({ event: z.enum(['labeled', 'unlabeled']) }).and(
  z.object({
    id: z.number().int().positive(),
    created_at: z.iso.datetime({ offset: true }),
    label: z.object({ name: z.string() }),
    actor: z.object({ login: z.string() }).nullable(),
  }),
);
const issueEventsSchema = z.array(z.array(z.object({ event: z.string() }).loose()));

// GitHub identifies the actor by account. Decision 0012 names the limitation of a shared account.
const OWNER_LOGIN = 'tamaycbn';

/** Verify the current application of a label. A removal and re-add starts a new approval. */
export function ownerAppliedLabel(repository: string, pr: number, label: string, read: GitHubRead): boolean {
  const answer = read('--paginate', '--slurp', `repos/${repository}/issues/${pr}/events?per_page=100`);
  if (answer === undefined) throw new Error(`The label history of #${pr} cannot be read.`);
  const pages = issueEventsSchema.parse(parsedJson(answer));
  const latest = pages
    .flat()
    .filter(({ event }) => event === 'labeled' || event === 'unlabeled')
    .map((entry) => labelEventSchema.parse(entry))
    .filter((entry) => entry.label.name === label)
    .sort(
      (left, right) => Date.parse(right.created_at) - Date.parse(left.created_at) || right.id - left.id,
    )[0];
  return latest?.event === 'labeled' && latest.actor?.login.toLowerCase() === OWNER_LOGIN;
}
