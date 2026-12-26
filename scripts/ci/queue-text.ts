import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from '../../lib/zod';
import { jumpRefusal } from '../../lib/testing/ci/queue-text';
import { tailwindScan } from '../../lib/testing/selection/fast-tier';

// Puts a text-only pull request at the front of the merge queue, or any other one with a reason, which
// it posts on the pull request (jumpRefusal says which one may). The queue still runs its `Check`
// before it lands.
// Usage: bun scripts/ci/queue-text.ts <pull request number> [--reason "<why it goes first>"]
const repositoryRoot = resolve(import.meta.dir, '../..');
const REPOSITORY = 'werk-flow/werkflow-app';
const { positionals, values } = parseArgs({
  args: process.argv.slice(2),
  allowPositionals: true,
  options: { reason: { type: 'string' } },
});
const [number] = positionals;
if (positionals.length !== 1 || !number || !/^\d+$/.test(number))
  throw new Error('Usage: bun scripts/ci/queue-text.ts <pull request number> [--reason "<why>"]');

const read = (...args: string[]): unknown =>
  JSON.parse(execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));

const { pullRequest: pull } = z
  .object({
    data: z.object({
      repository: z.object({
        pullRequest: z.object({
          id: z.string(),
          state: z.string(),
          isDraft: z.boolean(),
          headRefOid: z.string(),
          changedFiles: z.number(),
          mergeQueueEntry: z.object({ position: z.number() }).nullable(),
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
            id state isDraft headRefOid changedFiles mergeQueueEntry { position }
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
const stylesheet = readFileSync(resolve(repositoryRoot, 'app/globals.css'), 'utf8');
const queuePosition = pull.mergeQueueEntry?.position;
const refusal = jumpRefusal(
  { ...pull, files, queuePosition },
  await tailwindScan(stylesheet, repositoryRoot),
  values.reason,
);
if (refusal !== undefined) throw new Error(`#${number} cannot jump the queue: ${refusal}`);
// GitHub refuses to enqueue a pull request that already stands in the queue, so it leaves first.
if (queuePosition !== undefined)
  execFileSync(
    'gh',
    [
      'api',
      'graphql',
      '-f',
      'query=mutation($id: ID!) { dequeuePullRequest(input: { id: $id }) { clientMutationId } }',
      '-f',
      `id=${pull.id}`,
    ],
    { stdio: 'inherit' },
  );
// The head is pinned, so a push after the read above is refused.
try {
  execFileSync(
    'gh',
    [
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
    ],
    { stdio: 'inherit' },
  );
} catch (cause) {
  if (queuePosition === undefined) throw cause;
  throw new Error(
    `#${number} left the queue and did not get back in. Clear GitHub's reason above, then run this again.`,
    { cause },
  );
}
if (values.reason?.trim())
  execFileSync(
    'gh',
    [
      'pr',
      'comment',
      number,
      '-R',
      REPOSITORY,
      '--body',
      `Moved to the front of the merge queue: ${values.reason}`,
    ],
    { stdio: 'inherit' },
  );
