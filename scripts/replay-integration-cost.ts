import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { z } from 'zod';
import limit from '../lib/testing/selection/ci-cost-limit.json';
import { integrationCost } from '../lib/testing/selection/integration-cost';
import { prepareSelection } from './ci/selection';

const repository = resolve(import.meta.dir, '..');
const { firstMergedAt, lastMergedAt, mergedPullRequests, percentile } = limit.measurement;
const search = `merged:${firstMergedAt.slice(0, 10)}..${lastMergedAt.slice(0, 10)}`;
const cohortSchema = z.array(
  z.object({
    number: z.number().int().positive(),
    mergedAt: z.iso.datetime(),
    headRefOid: z.string().regex(/^[0-9a-f]{40}$/),
    mergeCommit: z.object({ oid: z.string().regex(/^[0-9a-f]{40}$/) }),
  }),
);
const answer = execFileSync(
  'gh',
  [
    'pr',
    'list',
    '-R',
    'werk-flow/werkflow-app',
    '--state',
    'merged',
    '--base',
    'main',
    '--search',
    search,
    '--limit',
    '250',
    '--json',
    'number,mergedAt,headRefOid,mergeCommit',
  ],
  { cwd: repository, encoding: 'utf8' },
);
const candidates = cohortSchema.parse(JSON.parse(answer));
const cohort = candidates.filter(({ mergedAt }) => mergedAt >= firstMergedAt && mergedAt <= lastMergedAt);
if (candidates.length === 250 || cohort.length !== mergedPullRequests)
  throw new Error(`The cohort query returned ${cohort.length} of ${mergedPullRequests} expected PRs.`);

const selection = await prepareSelection(repository);
const ranked = cohort
  .map(({ number, headRefOid, mergeCommit }) => {
    const { fast, durations, readable, plan } = selection({
      kind: 'change',
      base: `${mergeCommit.oid}^1`,
      head: headRefOid,
    });
    if (!readable)
      throw new Error(
        `Cannot replay #${number}. Fetch its head and landing history before measuring the cohort.`,
      );
    return { number, ...integrationCost(plan, fast, durations), exemption: plan.costExemption };
  })
  .sort((left, right) => left.seconds - right.seconds);

const measured = ranked[Math.ceil((ranked.length * percentile) / 100) - 1];
if (!measured) throw new Error('The cohort did not produce a percentile.');
console.info(
  JSON.stringify(
    {
      cohort: ranked,
      percentile,
      measuredSeconds: measured.seconds,
      configuredSeconds: limit.seconds,
      overConfiguredLimit: ranked
        .filter(({ seconds }) => seconds > limit.seconds)
        .map(({ number }) => number),
    },
    null,
    2,
  ),
);
