// Readers of kept results (scripts/ci-cost.ts, scripts/refresh-group-durations.ts) take every
// `ci-result-*` artifact GitHub still holds, and stop at one they cannot read.
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { type CiResult, readResult, readResults } from './results';

let folder = '';
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'ci-results-'));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const PLAN: CiResult = {
  version: 1,
  job: 'plan',
  shard: null,
  event: 'full',
  tree: 'a'.repeat(40),
  commit: 'c'.repeat(40),
  base: null,
  status: 'passed',
  groups: [],
  planReason: 'Every browser group: Nightly run',
  reusedFrom: null,
  listGrowthApproved: false,
  producer: 'github-actions',
  runUrl: 'https://ci.example/runs/1',
  startedAt: '2026-12-01T02:00:00.000Z',
  completedAt: '2026-12-01T02:01:00.000Z',
};

function write(path: string, value: unknown): string {
  const file = join(folder, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value));
  return file;
}

test.each(['midnight', 'ios'])('measurements omit retired job %s and Check refuses it', (job) => {
  const plan = (jobs: string[], skips: Record<string, string>, startedAt = PLAN.startedAt) => ({
    ...PLAN,
    startedAt,
    plan: { jobs, skips, shards: [], outputs: {} },
  });
  const ran = write('1/plan.json', plan(['plan', job, 'check'], { sql: 'No SQL.' }));
  const skipped = write(
    '2/plan.json',
    plan(['plan', 'check'], { [job]: 'Skipped.' }, '2026-12-02T02:00:00.000Z'),
  );
  const own = write(`1/${job}.json`, {
    ...PLAN,
    job,
    groups: job === 'ios' ? [{ id: 'step:ios-app', outcome: 'passed', durationMs: 1 }] : [],
  });
  expect(readResults(folder).map(({ job, plan }) => [job, plan?.jobs, plan?.skips])).toEqual([
    ['plan', ['plan', 'check'], { sql: 'No SQL.' }],
    ['plan', ['plan', 'check'], {}],
  ]);
  for (const file of [ran, skipped, own]) expect(readResult(file)).toHaveProperty('unreadable');
  write('3/plan.json', plan(['plan', 'nonsense'], {}));
  expect(() => readResults(folder)).toThrow('is no valid result');
});

test('a folder of artifacts yields every result at any depth, oldest first, and an unreadable one stops the reader', () => {
  write('200/ci-result-fast/fast.json', { ...PLAN, job: 'fast', startedAt: '2026-12-02T02:00:00.000Z' });
  write('100/ci-result-plan/plan.json', PLAN);
  write('200/ci-result-plan/plan.json', { ...PLAN, startedAt: '2026-12-02T01:00:00.000Z' });
  expect(readResults(folder).map(({ job, startedAt }) => `${job} ${startedAt}`)).toEqual([
    'plan 2026-12-01T02:00:00.000Z',
    'plan 2026-12-02T01:00:00.000Z',
    'fast 2026-12-02T02:00:00.000Z',
  ]);
  write('100/ci-result-sql/sql.json', { job: 'sql' });
  expect(() => readResults(folder)).toThrow('is no valid result');
});
