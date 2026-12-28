// check:changed scans lib/testing/selection/group-durations.json
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import type { CiResult } from '../ci/results';

/**
 * The recorded seconds each browser group and component area takes, which the CI plan packs shards
 * by (ci-plan.ts). They never remove a group from the selection.
 * `bun scripts/refresh-group-durations.ts` rewrites the file from the results of CI's full runs or
 * from verification reports.
 */
export const GROUP_DURATIONS_FILE = 'lib/testing/selection/group-durations.json';

const groupDurationsSchema = z.object({
  /** The runs the seconds come from. */
  source: z.string().min(1),
  /** The seconds of a group the file does not hold yet: the upper quartile of the recorded ones. */
  defaultSeconds: z.number().positive(),
  groups: z.record(z.string(), z.number().nonnegative()),
  /** The tests each component area declared when its seconds were recorded (`withTestGrowth`). */
  componentTests: z.record(z.string(), z.number().int().positive()),
});
export type GroupDurations = z.infer<typeof groupDurationsSchema>;

/** A recorded duration, or the default. */
export const groupSecondsOf =
  (durations: GroupDurations): ((id: string) => number) =>
  (id) =>
    durations.groups[id] ?? durations.defaultSeconds;

/** The committed durations; a missing or malformed file fails the plan. */
export function readGroupDurations(repositoryRoot: string): GroupDurations {
  return groupDurationsSchema.parse(
    JSON.parse(readFileSync(resolve(repositoryRoot, GROUP_DURATIONS_FILE), 'utf8')),
  );
}

/** The tests each component area's specs declare in this checkout. */
export function declaredComponentTests(
  repositoryRoot: string,
  groups: readonly { id: string; kind: string; files: readonly string[] }[],
): Record<string, number> {
  const declared = (file: string): number =>
    readFileSync(resolve(repositoryRoot, file), 'utf8').match(/^\s*test\(/gm)?.length ?? 0;
  return Object.fromEntries(
    groups
      .filter((group) => group.kind === 'ui')
      .map((group) => [group.id, group.files.reduce((sum, file) => sum + declared(file), 0)]),
  );
}

/**
 * The recorded durations with each component area's seconds raised by the tests it gained since. The
 * areas grew by 43 % in two days once, and shards packed on the old seconds ran into their job's
 * timeout (werk-flow/werkflow-app#1701). An area that lost tests keeps its recorded seconds.
 */
export function withTestGrowth(
  durations: GroupDurations,
  declared: Readonly<Record<string, number>>,
): GroupDurations {
  const grown = Object.entries(durations.componentTests).flatMap(([id, recorded]) => {
    const seconds = durations.groups[id];
    const growth = (declared[id] ?? 0) / recorded;
    return seconds !== undefined && growth > 1 ? [[id, Math.round(seconds * growth)] as const] : [];
  });
  return { ...durations, groups: { ...durations.groups, ...Object.fromEntries(grown) } };
}

const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.floor((sorted.length - 1) / 2)] ?? 0;
};

/**
 * The group results of the newest `last` ended full runs among CI's results (`readResults`, oldest
 * first): what each browser and component shard reported on GitHub's runners. A run counts only while
 * its newest result is its ended Check, so a rerun in progress keeps it out, and each shard counts
 * once, by its newest completed result before that Check. Only a CI runner's results count, and only a
 * passed group's seconds reach the durations (`refreshGroupDurations`).
 */
export function fullRunGroupResults(
  receipts: readonly CiResult[],
  last: number,
): { results: { groupId: string; status: string; durationMs: number }[]; runs: string[]; dates: string[] } {
  const full = receipts.filter(
    (receipt): receipt is CiResult & { runUrl: string } =>
      receipt.event === 'full' && receipt.producer !== null && receipt.runUrl !== null,
  );
  const newestOf = new Map<string, number>();
  for (const [index, receipt] of full.entries()) newestOf.set(receipt.runUrl, index);
  const ended = [...newestOf].filter(([, index]) => {
    const receipt = full[index];
    return receipt?.job === 'check' && receipt.completedAt !== null;
  });
  const runs = ended
    .toSorted(([, left], [, right]) => left - right)
    .slice(-last)
    .map(([runUrl]) => runUrl);
  // The newest receipt of each shard first: a rerun that left only its start keeps the shard out.
  const shards = new Map<string, CiResult>();
  for (const [index, receipt] of full.entries()) {
    if (receipt.job !== 'browser' && receipt.job !== 'components') continue;
    if (!runs.includes(receipt.runUrl) || index > (newestOf.get(receipt.runUrl) ?? -1)) continue;
    shards.set(`${receipt.runUrl} ${receipt.job} ${receipt.shard}`, receipt);
  }
  return {
    results: [...shards.values()]
      .filter((receipt) => receipt.completedAt !== null)
      .flatMap((receipt) =>
        receipt.groups.map((group) => ({
          groupId: group.id,
          status: group.outcome,
          durationMs: group.durationMs,
        })),
      ),
    runs,
    dates: runs.flatMap((runUrl) => full[newestOf.get(runUrl) ?? -1]?.startedAt.slice(0, 10) ?? []),
  };
}

/**
 * The durations after `results`: each registered group takes the median of its passed results, or
 * keeps its recorded seconds; a group no longer registered drops out. A failed or blocked result
 * can stop early, so it never counts. A component area with a new median also takes its `declared`
 * tests.
 */
export function refreshGroupDurations(input: {
  current: GroupDurations;
  results: readonly { groupId: string; status: string; durationMs: number }[];
  registered: readonly string[];
  declared: Readonly<Record<string, number>>;
  source: string;
}): GroupDurations {
  const groups: Record<string, number> = {};
  const componentTests: Record<string, number> = {};
  for (const id of [...input.registered].sort()) {
    const passed = input.results
      .filter((result) => result.groupId === id && result.status === 'passed')
      .map((result) => result.durationMs / 1000);
    const seconds = passed.length ? Math.round(median(passed)) : input.current.groups[id];
    if (seconds !== undefined) groups[id] = seconds;
    const tests = (passed.length ? input.declared[id] : undefined) ?? input.current.componentTests[id];
    if (tests) componentTests[id] = tests;
  }
  const recorded = Object.values(groups).sort((left, right) => left - right);
  const upperQuartile = recorded[Math.floor((recorded.length - 1) * 0.75)];
  return {
    source: input.source,
    defaultSeconds: upperQuartile && upperQuartile > 0 ? upperQuartile : input.current.defaultSeconds,
    groups,
    componentTests,
  };
}
