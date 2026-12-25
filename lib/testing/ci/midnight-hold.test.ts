import { expect, test } from 'bun:test';
import { heldShardsUnreachable } from './midnight-hold';

const RUN = { repository: 'o/r', id: '48413991848', attempt: '2' };

type Job = { name: string; status: string; conclusion: string | null };
const job = (name: string, state: string): Job =>
  state === 'queued' || state === 'running'
    ? { name, status: state === 'queued' ? 'queued' : 'in_progress', conclusion: null }
    : { name, status: 'completed', conclusion: state };

/** The hold's answer when the attempt's jobs read as these pages. */
const decide = (...pages: Job[][]): string | undefined =>
  heldShardsUnreachable(RUN, () => JSON.stringify(pages.map((jobs) => ({ jobs }))));

/** A queue run's jobs while the hold runs, with Fast and Lint in the given states. */
const queueRun = (fast: string, lint = 'success'): Job[] => [
  job('Plan', 'success'),
  job('Lint', lint),
  job('Fast', fast),
  job('Component contracts 1', 'success'),
  job('Midnight wait', 'running'),
  job('Browser ${{ matrix.shard }}', 'queued'),
];

test('the hold reads every page of its own run attempt with gh flags that keep the raw answer', () => {
  const reads: (readonly string[])[] = [];
  heldShardsUnreachable(RUN, (args) => {
    reads.push(args);
    return undefined;
  });
  expect(reads).toEqual([
    ['api', '--paginate', '--slurp', 'repos/o/r/actions/runs/48413991848/attempts/2/jobs?per_page=100'],
  ]);
});

test('a Fast that is queued, running or passed keeps the hold', () => {
  for (const state of ['queued', 'running', 'success'])
    expect([state, decide(queueRun(state))]).toEqual([state, undefined]);
});

test('a Fast that ended failed, cancelled, skipped or timed out ends the hold and names the state', () => {
  for (const state of ['failure', 'cancelled', 'skipped', 'timed_out'])
    expect(decide(queueRun(state))).toBe(`Fast ended ${state}, so no browser shard of this run can start.`);
});

test('a Lint that failed ends the hold; one that runs, passed or was reused keeps it', () => {
  for (const state of ['failure', 'cancelled', 'timed_out'])
    expect(decide(queueRun('running', state))).toBe(
      `Lint ended ${state}, so no browser shard of this run can start.`,
    );
  for (const state of ['queued', 'running', 'success', 'skipped'])
    expect([state, decide(queueRun('success', state))]).toEqual([state, undefined]);
});

test("a caller's run names the called jobs with its job's name, and Fast's end on a later page counts", () => {
  const called = (jobs: Job[]): Job[] =>
    jobs.map((entry) => ({ ...entry, name: `Full run / ${entry.name}` }));
  expect(decide([job('Decide', 'success')], called(queueRun('failure')))).toBe(
    'Full run / Fast ended failure, so no browser shard of this run can start.',
  );
  expect(decide([job('Decide', 'success')], called(queueRun('running')))).toBeUndefined();
  // A job whose name only ends in the name is another job.
  expect(decide([job('Plan', 'success'), job('Smoke Fast', 'failure')])).toBeUndefined();
});

test('an answer that cannot say how Fast ended keeps the hold', () => {
  const unreadable: [string, string | undefined][] = [
    ['gh failed', undefined],
    ['not JSON', '{'],
    ['not the jobs shape', JSON.stringify([{ jobs: [{ name: 'Fast' }] }])],
    ['one page, not the slurped pages', JSON.stringify({ jobs: queueRun('failure') })],
    ['no Fast', JSON.stringify([{ jobs: queueRun('failure').filter((entry) => entry.name !== 'Fast') }])],
    ['two Fast jobs', JSON.stringify([{ jobs: [...queueRun('failure'), job('Other / Fast', 'failure')] }])],
    [
      'completed without a conclusion',
      JSON.stringify([{ jobs: [{ name: 'Fast', status: 'completed', conclusion: null }] }]),
    ],
  ];
  for (const [name, body] of unreadable)
    expect([name, heldShardsUnreachable(RUN, () => body)]).toEqual([name, undefined]);
});
