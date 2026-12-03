// Growth labels rerun Fast. The CI cost label reruns Plan, which also reruns Fast and Check.
import { expect, test } from 'bun:test';
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readWorkflow } from './ci-workflow';
import { GROWTH_APPROVAL_LABELS } from './publication/shrink-only-lists';
import { temporaryDirectory } from './temporary-directory';

const listGrowth = readWorkflow('list-growth.yml');
const SHA = 'a'.repeat(40);

// Answers like gh: `--jq` runs through real jq, so the step's own filters are under test.
const GH_STUB = `#!/usr/bin/env bash
echo "$*" >> "$STUB/gh.calls"
filter=.
previous=
for argument in "$@"; do
  if test "$previous" = --jq; then filter="$argument"; fi
  previous="$argument"
done
case "$*" in
  'api --paginate --slurp repos/owner/repo/issues/5/events?'*) cat "$STUB/events.json" ;;
  'api --paginate --slurp repos/owner/repo/actions/runs/10/jobs?'*) cat "$STUB/jobs.json" ;;
  'api repos/owner/repo/actions/workflows/ci.yml/runs?'*) jq -r "$filter" "$STUB/runs.json" ;;
  'run watch '*) ;;
  'api repos/owner/repo/pulls/5 '*) echo "$SHA" ;;
  'run view '*) jq -nr '{jobs: [{name: "Fast", databaseId: 77}, {name: "Plan", databaseId: 88}]}' | jq -r "$filter" ;;
  'run rerun '*) ;;
  *) echo "unexpected gh $*" >&2; exit 1 ;;
esac
`;

const initialPlan = '2026-12-03T10:00:00Z';
const costChange = '2026-12-03T10:01:00Z';
const refreshedPlan = '2026-12-03T10:02:00Z';

test.each([
  {
    order: 'growth then cost',
    changes: [
      { costEvent: false, pending: false, started: initialPlan, job: 'Fast', id: 77 },
      { costEvent: true, pending: true, started: initialPlan, job: 'Plan', id: 88 },
    ],
  },
  {
    order: 'cost then growth',
    changes: [
      { costEvent: true, pending: true, started: initialPlan, job: 'Plan', id: 88 },
      { costEvent: false, pending: true, started: refreshedPlan, job: 'Fast', id: 77 },
    ],
  },
  {
    order: 'growth replacing the pending cost event',
    changes: [{ costEvent: false, pending: true, started: initialPlan, job: 'Plan', id: 88 }],
  },
])("$order reruns the correct job on the PR's newest run on this head", ({ changes }) => {
  const stub = temporaryDirectory('list-growth-');
  writeFileSync(join(stub, 'gh'), GH_STUB);
  chmodSync(join(stub, 'gh'), 0o755);
  const run = (id: number, pr: number, sha = SHA) => ({ id, head_sha: sha, pull_requests: [{ number: pr }] });
  writeFileSync(
    join(stub, 'runs.json'),
    JSON.stringify({ workflow_runs: [run(30, 6), run(20, 5, 'b'.repeat(40)), run(10, 5), run(9, 5)] }),
  );
  for (const { costEvent, pending, started, job, id } of changes) {
    writeFileSync(join(stub, 'gh.calls'), '');
    writeFileSync(
      join(stub, 'events.json'),
      JSON.stringify([
        pending ? [{ event: 'unlabeled', label: { name: 'approved: ci cost' }, created_at: costChange }] : [],
      ]),
    );
    writeFileSync(
      join(stub, 'jobs.json'),
      JSON.stringify([
        {
          jobs: [
            { name: 'Plan', started_at: started },
            { name: 'Fast', started_at: refreshedPlan },
          ],
        },
      ]),
    );
    const result = listGrowth.runStep('rerun', "Rerun the head commit's approval check", {
      env: {
        PATH: `${stub}:${process.env.PATH}`,
        STUB: stub,
        GH_TOKEN: 'token',
        GH_REPO: 'owner/repo',
        PR: '5',
        SHA,
        COST_EVENT: String(costEvent),
      },
    });
    expect(result.output).toContain(`Reran ${job} and Check in CI run 10`);
    expect(result.passed).toBe(true);
    expect(readFileSync(join(stub, 'gh.calls'), 'utf8')).toContain(`run rerun 10 --job ${id}`);
  }
});

test('only growth and CI cost labels rerun the approval check', () => {
  const condition = listGrowth.text('jobs', 'rerun', 'if');
  const named = [...condition.matchAll(/github\.event\.label\.name == '([^']+)'/g)].map((match) => match[1]);
  expect(named.toSorted()).toEqual([...GROWTH_APPROVAL_LABELS, 'approved: ci cost'].toSorted());
  expect(listGrowth.text('jobs', 'rerun', 'concurrency', 'group')).toBe(
    'list-growth-${{ github.event.pull_request.number }}-${{ github.event.pull_request.head.sha }}',
  );
  expect(listGrowth.at('jobs', 'rerun', 'concurrency', 'cancel-in-progress')).toBe(false);
});
