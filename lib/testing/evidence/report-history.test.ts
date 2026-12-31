import { expect, test } from 'bun:test';
import { mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isJsonRecord } from '../../supabase/json';
import { readReportHistory } from './report-history';
import { temporaryDirectory } from '../temporary-directory';

const digest = (character: string): string => character.repeat(64);
const snapshot = {
  version: 1,
  files: { 'lib/a.ts': digest('a'), 'lib/b.ts': digest('b') },
  environment: digest('e'),
};
const result = (groupId: string, status: 'passed' | 'failed') => ({
  groupId,
  fingerprint: digest('f'),
  status,
  startedAt: '2026-10-23T10:00:00.000Z',
  completedAt: '2026-10-23T10:01:00.000Z',
  durationMs: 60_000,
  runKey: null,
  buildId: null,
  logPath: 'x.log',
  reason: null,
});
const report = (
  id: string,
  status: 'passed' | 'failed',
  files = snapshot.files,
  mergeBase: string | undefined = undefined,
) => ({
  version: 1,
  id,
  mergeBase,
  startedAt: '2026-10-23T10:00:00.000Z',
  completedAt: '2026-10-23T10:02:00.000Z',
  mode: 'change',
  target: 'local',
  status,
  snapshot: { ...snapshot, files },
  scope: 'all-required-groups',
  jobs: 1,
  selected: ['unit:all'],
  // A reused result written before 2026-10-23 carried its report's whole snapshot.
  results: [{ ...result('unit:all', status), snapshot }],
  measurements: { 'unit:all': { large: 'table' } },
  labCounts: {},
});

function archiveWith(reports: ReturnType<typeof report>[]): { archive: string; cache: string } {
  const root = temporaryDirectory('report-history-');
  const archive = join(root, 'verification');
  for (const entry of reports) {
    mkdirSync(join(archive, entry.id), { recursive: true });
    writeFileSync(join(archive, entry.id, 'report.json'), JSON.stringify(entry));
  }
  return { archive, cache: join(root, 'verification-history.json') };
}

test('the history holds every report in start order with its snapshot and results, without the bulk', () => {
  const { archive, cache } = archiveWith([
    report('2026-10-23T1000-a', 'failed'),
    report('2026-10-23T1100-b', 'passed', { ...snapshot.files, 'lib/b.ts': digest('c') }, 'base'),
  ]);
  const first = readReportHistory(archive, cache);
  expect(first.map((entry) => entry.id)).toEqual(['2026-10-23T1000-a', '2026-10-23T1100-b']);
  expect(first[1]?.snapshot.files['lib/b.ts']).toBe(digest('c'));
  expect(first[0]?.results[0]).not.toHaveProperty('snapshot');
  expect(first[0]).not.toHaveProperty('measurements');
  // A report written before 2026-12-24 names no merge base and stays readable.
  expect(first.map((entry) => entry.mergeBase)).toEqual([undefined, 'base']);
  // The second read comes from the cache and returns the same history.
  expect(readReportHistory(archive, cache)).toEqual(first);
  expect(JSON.parse(readFileSync(cache, 'utf8')).snapshots).toHaveLength(2);
});

test('a pass of some specs of a group is no result of the group, while their failure is', () => {
  const narrowed = (id: string, status: 'passed' | 'failed') => ({
    ...report(id, status),
    results: [
      { ...result('ui:contracts:work', status), snapshot, specs: ['tests/ui-contracts/work-board.spec.ts'] },
    ],
  });
  const { archive, cache } = archiveWith([
    report('2026-10-23T1000-a', 'failed'),
    narrowed('2026-10-23T1100-b', 'passed'),
    narrowed('2026-10-23T1200-c', 'failed'),
  ]);
  // Read twice: from the reports, then from the cache.
  for (const history of [readReportHistory(archive, cache), readReportHistory(archive, cache)])
    expect(history.map(({ results }) => results.map(({ groupId, status }) => [groupId, status]))).toEqual([
      [['unit:all', 'failed']],
      [],
      [['ui:contracts:work', 'failed']],
    ]);
});

test('probe: a rewritten, removed or added report and a damaged cache never serve stale history', () => {
  const { archive, cache } = archiveWith([report('r1', 'failed'), report('r2', 'passed')]);
  readReportHistory(archive, cache);
  // A finished report rewrites its file: the cache entry of the old content no longer counts.
  const file = join(archive, 'r1', 'report.json');
  writeFileSync(file, JSON.stringify(report('r1', 'passed')));
  utimesSync(file, new Date('2026-01-02T10:00:00.000Z'), new Date('2026-01-02T10:00:00.000Z'));
  expect(readReportHistory(archive, cache).map((entry) => entry.status)).toEqual(['passed', 'passed']);
  rmSync(join(archive, 'r2'), { recursive: true });
  expect(readReportHistory(archive, cache).map((entry) => entry.id)).toEqual(['r1']);
  writeFileSync(cache, '{"version":1,"pairs":[],"snapshots":[{"environment":"x","pairs":"7"}]');
  expect(readReportHistory(archive, cache).map((entry) => entry.id)).toEqual(['r1']);
  // An index outside the pair table is a damaged cache, not an empty snapshot.
  const damaged: unknown = JSON.parse(readFileSync(cache, 'utf8'));
  const snapshots = isJsonRecord(damaged) ? damaged.snapshots : undefined;
  const first: unknown = Array.isArray(snapshots) ? snapshots[0] : undefined;
  if (!isJsonRecord(first)) throw new Error('The cache holds no snapshot to damage.');
  first.pairs = '999';
  writeFileSync(cache, JSON.stringify(damaged));
  expect(readReportHistory(archive, cache)[0]?.snapshot.files).toEqual(snapshot.files);
});
