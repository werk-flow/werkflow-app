import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from '../../lib/zod';
import { queueDecision } from '../../lib/testing/ci/queue-pr';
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

const queuePosition = pull.mergeQueueEntry?.position;
const decision = queueDecision({ ...pull, files, queuePosition }, await readScan(), values.reason);
const write = (...args: string[]) => execFileSync('gh', args, { stdio: ['ignore', 'ignore', 'inherit'] });

if (decision.kind === 'refuse') {
  console.error(`#${number} cannot queue because ${decision.message}.`);
  process.exitCode = 1;
} else if (decision.kind === 'unchanged') {
  console.info(`#${number} ${decision.message}.`);
} else if (decision.kind === 'ordinary') {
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
  console.info(`#${number} diff may affect the build, ordinary place.`);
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
