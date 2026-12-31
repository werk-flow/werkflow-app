import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { readResults } from '../lib/testing/ci/results';
import { groupResultSchema } from '../lib/testing/evidence/group-evidence';
import { countsForGroup } from '../lib/testing/evidence/report-history';
import {
  declaredComponentTests,
  fullRunGroupResults,
  GROUP_DURATIONS_FILE,
  readGroupDurations,
  refreshGroupDurations,
} from '../lib/testing/selection/group-durations';
import { getTestGroups } from '../lib/testing/selection/test-groups';

// Rewrites lib/testing/selection/group-durations.json from CI runs: each browser group and component
// area takes the median of its passed results in them, and each area the tests this checkout declares.
// Run it on the commit of the newest of those runs, so the counts belong to the seconds, and commit the
// file through a pull request.
// Usage: bun scripts/refresh-group-durations.ts --results <folder> [--last <n>] [--source "<which runs>"]
//        bun scripts/refresh-group-durations.ts --source "<which runs>" <report.json>...
//   --results  A folder with the `ci-result-*` artifacts of full runs, one folder per run: `gh run
//              download <run id> -p 'ci-result-*' -D <folder>/<run id>`. --last takes the newest n of
//              them, default 5, the number the committed durations were first taken from.
//   <report.json>  Verification reports of CI runs, with --source naming them.
const repository = resolve(import.meta.dir, '..');
const usage =
  'Usage: bun scripts/refresh-group-durations.ts --results <folder> [--last <n>] [--source "<which runs>"]\n' +
  '       bun scripts/refresh-group-durations.ts --source "<which runs>" <report.json>...';
const { values, positionals: reports } = parseArgs({
  allowPositionals: true,
  options: {
    source: { type: 'string' },
    results: { type: 'string' },
    last: { type: 'string', default: '5' },
  },
});
const last = Number(values.last);
if (!Number.isInteger(last) || last < 1 || Boolean(values.results) === reports.length > 0)
  throw new Error(usage);

type Result = { groupId: string; status: string; durationMs: number };

function fromFullRuns(folder: string): { results: Result[]; source: string } {
  const { results, runs, dates } = fullRunGroupResults(readResults(resolve(folder)), last);
  if (!runs.length) throw new Error(`${folder} holds no completed full run of a CI runner.`);
  return {
    results,
    source:
      values.source ??
      `The median of the browser and component shards of the ${runs.length} newest full runs of CI (${dates[0]} to ${dates.at(-1)}): ${runs.join(', ')}.`,
  };
}

const reportSchema = z.object({ results: z.array(groupResultSchema) });
const { results, source }: { results: Result[]; source: string } = values.results
  ? fromFullRuns(values.results)
  : {
      results: reports.flatMap((path) =>
        reportSchema.parse(JSON.parse(readFileSync(resolve(path), 'utf8'))).results.filter(countsForGroup),
      ),
      source: values.source ?? '',
    };
if (!source) throw new Error(usage);
const registered = getTestGroups(repository).filter((group) =>
  ['golden', 'audit', 'ui'].includes(group.kind),
);
const refreshed = refreshGroupDurations({
  current: readGroupDurations(repository),
  results,
  registered: registered.map((group) => group.id),
  declared: declaredComponentTests(repository, registered),
  source,
});
writeFileSync(resolve(repository, GROUP_DURATIONS_FILE), `${JSON.stringify(refreshed, null, 2)}\n`);
console.info(
  `[durations] ${Object.keys(refreshed.groups).length} groups from ${results.length} results; default ${refreshed.defaultSeconds} s.`,
);
