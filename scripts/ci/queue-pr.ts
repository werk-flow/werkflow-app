import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from '../../lib/zod';
import { queueDecision, waitForCheapJump } from '../../lib/testing/ci/queue-pr';
import { tailwindScan } from '../../lib/testing/selection/fast-tier';

const repositoryRoot = resolve(import.meta.dir, '../..');
const REPOSITORY = 'werk-flow/werkflow-app';
const { positionals, values } = parseArgs({
  args: process.argv.slice(2),
  allowPositionals: true,
  options: { reason: { type: 'string' } },
});
const [number] = positionals;
if (positionals.length !== 1 || !number || !/^\d+$/.test(number))
  throw new Error('Usage: bun scripts/ci/queue-pr.ts <pull request number> [--reason "<why>"]');

const read = (...args: string[]): unknown =>
  JSON.parse(execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));

async function readScan() {
  try {
    return await tailwindScan(
      readFileSync(resolve(repositoryRoot, 'app/globals.css'), 'utf8'),
      repositoryRoot,
    );
  } catch {
    // -- An unreadable stylesheet or scanner cannot establish that the diff is text alone.
    return undefined;
  }
}

async function readQueue() {
  const { pullRequest: pull, mergeQueue } = z
    .object({
      data: z.object({
        repository: z.object({
          pullRequest: z.object({
            id: z.string(),
            state: z.string(),
            isDraft: z.boolean(),
            baseRefName: z.string(),
            stack: z.object({ size: z.number() }).nullable(),
            headRefOid: z.string(),
            changedFiles: z.number(),
            mergeQueueEntry: z.object({ position: z.number() }).nullable(),
          }),
          mergeQueue: z.object({
            entries: z.object({
              totalCount: z.number(),
              nodes: z.array(
                z.object({
                  headCommit: z
                    .object({
                      checkSuites: z.object({ nodes: z.array(z.object({ createdAt: z.string() })) }),
                    })
                    .nullable(),
                }),
              ),
            }),
          }),
        }),
      }),
    })
    .parse(
      read(
        'api',
        'graphql',
        '-f',
        `query=query($number: Int!) {
          repository(owner: "werk-flow", name: "werkflow-app") {
            pullRequest(number: $number) {
              id state isDraft baseRefName stack { size } headRefOid changedFiles mergeQueueEntry { position }
            }
            mergeQueue(branch: "main") {
              entries(first: 1) { totalCount nodes { headCommit { checkSuites(first: 1) { nodes { createdAt } } } } }
            }
          }
        }`,
        '-F',
        `number=${number}`,
      ),
    ).data.repository;
  const files = z
    .array(z.array(z.object({ filename: z.string(), previous_filename: z.string().optional() })))
    .parse(read('api', '--paginate', '--slurp', `repos/${REPOSITORY}/pulls/${number}/files?per_page=100`))
    .flat();
  const queuePosition = pull.mergeQueueEntry?.position;
  const entriesAhead = queuePosition === undefined ? mergeQueue.entries.totalCount : queuePosition - 1;
  const stacked = pull.stack !== null;
  return {
    pull,
    headRefOid: pull.headRefOid,
    queuePosition,
    stacked,
    decision: queueDecision(
      { ...pull, stacked, files, queuePosition, entriesAhead },
      await readScan(),
      values.reason,
    ),
    // GitHub creates the check suites of a queue entry when its build starts.
    frontBuildStartedAt: mergeQueue.entries.nodes[0]?.headCommit?.checkSuites.nodes[0]?.createdAt,
  };
}

const { pull, queuePosition, stacked, decision } = await waitForCheapJump(readQueue, (waited) => {
  if (waited === 0)
    console.info(`#${number} waits up to 20 minutes for a cheap moment to jump. Leave this running.`);
  return Bun.sleep(60_000);
});
const write = (...args: string[]) => execFileSync('gh', args, { stdio: ['ignore', 'ignore', 'inherit'] });

/** GitHub queues a stacked PR only through this request, and answers before it knows the result. */
async function queueStacked() {
  const path = `repos/${REPOSITORY}/pulls/${number}/merge-async`;
  const answer = z.object({
    status: z.string(),
    details: z.object({ message: z.string(), uuid: z.string().optional() }),
  });
  let result = answer.parse(
    read(
      ...['api', '-X', 'PUT', path, '-f', `sha=${pull.headRefOid}`],
      ...['-f', 'merge_action=merge_queue', '-F', 'bypass_rules=false'],
    ),
  );
  const { uuid } = result.details;
  for (let reads = 0; result.status === 'pending' && uuid && reads < 120; reads++) {
    await Bun.sleep(500);
    result = answer.parse(read('api', `${path}/${uuid}`));
  }
  if (result.status !== 'enqueued')
    throw new Error(`#${number} has no place yet. GitHub says ${result.status}: ${result.details.message}`);
}

if (decision.kind === 'refuse') {
  console.error(`#${number} cannot queue because ${decision.message}.`);
  process.exitCode = 1;
} else if (decision.kind === 'unchanged') {
  console.info(`#${number} ${decision.message}.`);
} else if (decision.kind === 'ordinary') {
  if (stacked) await queueStacked();
  else
    write(
      'pr',
      'merge',
      number,
      '--squash',
      '--auto',
      '--match-head-commit',
      pull.headRefOid,
      '-R',
      REPOSITORY,
    );
  console.info(`#${number} takes its ordinary place.`);
} else {
  // The reason goes first, so a jump never lacks one, whatever fails after it.
  if (decision.reason)
    write(
      'pr',
      'comment',
      number,
      '-R',
      REPOSITORY,
      '--body',
      `Moving to the front of the merge queue: ${decision.reason}`,
    );
  try {
    // GitHub refuses to enqueue a PR twice. Only a jump can cost an existing place.
    if (queuePosition !== undefined)
      write(
        'api',
        'graphql',
        '-f',
        'query=mutation($id: ID!) { dequeuePullRequest(input: { id: $id }) { clientMutationId } }',
        '-f',
        `id=${pull.id}`,
      );
    write(
      'api',
      'graphql',
      '-f',
      `query=mutation($id: ID!, $head: GitObjectID!) {
        enqueuePullRequest(input: { pullRequestId: $id, expectedHeadOid: $head, jump: true }) {
          mergeQueueEntry { position state }
        }
      }`,
      '-f',
      `id=${pull.id}`,
      '-f',
      `head=${pull.headRefOid}`,
    );
  } catch (cause) {
    // A lost answer can hide a write that GitHub made, so the place is unknown until the next read.
    throw new Error(
      `#${number} may be out of the queue. Clear GitHub's reason above, then run this again: it reads the place first.`,
      { cause },
    );
  }
  console.info(`#${number} ${decision.reason?.replace(/\s+/g, ' ') ?? 'text only'}, front.`);
}
