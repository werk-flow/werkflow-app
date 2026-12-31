import type { FastTierGroup } from './fast-tier';
import { closure } from './fast-tier';
import { groupSecondsOf, type GroupDurations } from './group-durations';

const CONTRACT_RUNNER = ['tests/ui-contracts/run.ts', 'tests/ui-contracts/playwright.config.ts'];
/** The runner's replacement rules: both builds apply their own, so each counts where it changes a build. */
const REPLACEMENTS = 'tests/ui-contracts/replacements.ts';
/** What both builds share: the installed packages, and the settings they are installed and resolved by. */
const SHARED_BY_BUILDS =
  /^(?:(?:packages\/[^/]+\/)?package\.json|bun\.lock|bunfig\.toml|tsconfig[^/]*\.json|patches\/.+)$/;
/** A run of one area builds the bundle and starts the browser before its first test. */
const AREA_START_SECONDS = 30;

/**
 * Why the selected component areas run whole, or undefined when a comparison of the contract builds
 * before and after the change can narrow them to specs (contract-comparison.ts). The comparison sees
 * what a build and a spec hold, so a change to anything else a contract runs with keeps every spec.
 */
export function wholeAreasReason(input: {
  graph: ReadonlyMap<string, readonly string[]>;
  changedFiles: readonly string[] | undefined;
  /** Dependency files that moved only lint or type packages. */
  lintOnly: readonly string[];
  /** Why every group runs, or every component area (ci-plan.ts `ToolingClass`). */
  fullReason: string | undefined;
  toolingReason: string | undefined;
}): string | undefined {
  if (input.fullReason ?? input.toolingReason) return input.fullReason ?? input.toolingReason;
  if (!input.changedFiles) return 'The diff against the base could not be read';
  const runner = closure(input.graph, CONTRACT_RUNNER);
  if (runner.unresolved) return 'The contract runner has an unresolved import';
  const file = input.changedFiles.find(
    (changed) =>
      !input.lintOnly.includes(changed) &&
      (SHARED_BY_BUILDS.test(changed) || (changed !== REPLACEMENTS && runner.files.has(changed))),
  );
  return file && `The contract runner or the packages changed (${file})`;
}

type NarrowedComponents = {
  /** The selected areas that hold an affected spec. */
  components: string[];
  /** The affected specs of each area that does not run whole. */
  specs: Record<string, string[]>;
  /** The durations with each narrowed area's seconds cut to the share of its tests that run. */
  durations: GroupDurations;
};

/** Narrows the selected component areas to the affected specs. */
export function narrowComponents(input: {
  components: readonly string[];
  groups: readonly FastTierGroup[];
  affected: ReadonlySet<string>;
  durations: GroupDurations;
  /** The tests each spec declares (`declaredComponentTests`). */
  testsIn: (specs: readonly string[]) => number;
}): NarrowedComponents {
  const seconds = groupSecondsOf(input.durations);
  const areas = input.groups
    .filter(({ id }) => input.components.includes(id))
    .map(({ id, files }) => ({ id, files, specs: files.filter((file) => input.affected.has(file)) }))
    .filter(({ specs }) => specs.length > 0);
  // `--specs` separates its names by commas, so an area with a name that holds one runs whole.
  const narrowed = areas.filter(
    ({ files, specs }) => specs.length < files.length && !specs.some((spec) => spec.includes(',')),
  );
  const share = ({ files, specs }: (typeof areas)[number]): number =>
    input.testsIn(specs) / Math.max(1, input.testsIn(files));
  return {
    components: areas.map(({ id }) => id),
    specs: Object.fromEntries(narrowed.map(({ id, specs }) => [id, specs])),
    durations: {
      ...input.durations,
      groups: {
        ...input.durations.groups,
        ...Object.fromEntries(
          narrowed.map((area) => [
            area.id,
            Math.min(seconds(area.id), Math.round(AREA_START_SECONDS + seconds(area.id) * share(area))),
          ]),
        ),
      },
    },
  };
}

/** Keeps only `specs` in each component group that holds one of them (`scripts/verify.ts --specs`). */
export function withSpecs<Group extends FastTierGroup>(
  groups: readonly Group[],
  specs: readonly string[],
): Group[] {
  const unknown = specs.find(
    (spec) => !groups.some(({ kind, files }) => kind === 'ui' && files.includes(spec)),
  );
  if (unknown) throw new Error(`--specs: no component group holds ${unknown}.`);
  return groups.map((group) => {
    const files = group.kind === 'ui' ? group.files.filter((file) => specs.includes(file)) : [];
    return files.length ? { ...group, files } : group;
  });
}
