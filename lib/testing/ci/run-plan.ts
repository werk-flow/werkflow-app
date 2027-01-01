// Which jobs a CI run executes, and why each other job does not (scripts/ci/job.ts plan).
import { z } from 'zod';
import { componentAreaGroups } from '../selection/component-areas';
import { ANDROID_SHARDS, ANDROID_STEP, CI_DAG, CI_JOBS, type CiEvent, type CiJob } from './dag';
import type { CiShard, RunPlan } from './results';

const PR_BROWSER_SKIP =
  "A pull request's run is the fast tier. Its browser groups run once, in the integration run (owner decision D1, werk-flow/werkflow-planning#503).";

/** A planner output read as a group list; empty when the key is missing or empty. */
const groupList = (value: string | undefined): string[] => (value ? value.split(',') : []);

/**
 * The groups a job's result holds, in its order: the planner's selection for the job
 * (lib/testing/selection/fast-tier.ts), then the steps it runs beside them (`step:` ids), so
 * `Check` can require every one. A browser or component shard's
 * groups come from its plan entry. Plan and check hold none.
 */
export function plannedGroups(
  job: CiJob,
  outputs: Readonly<Record<string, string>>,
  shardGroups?: string,
): string[] {
  switch (job) {
    case 'lint':
      return groupList(outputs.selected_lint);
    case 'fast':
      return [
        ...groupList(outputs.selected_static),
        ...groupList(outputs.selected_unit),
        ...(outputs.text_only === 'true' ? ['step:text-tests'] : []),
      ];
    case 'build':
      return ['step:build'];
    case 'sql':
      return [...groupList(outputs.selected_sql), 'step:types', 'step:advisors', 'step:seed'];
    case 'components':
      return groupList(shardGroups);
    case 'invoices':
      return groupList(outputs.selected_invoices);
    case 'android':
      return groupList(outputs.selected_devices).filter((step) => step === ANDROID_STEP);
    case 'browser':
      return [...groupList(shardGroups), 'step:server'];
    case 'plan':
    case 'check':
      return [];
  }
}

/** A recorded step beside the verification groups, such as `step:build`. */
export const isStep = (id: string): boolean => id.startsWith('step:');

/** A plan's shards; each entry has a positive whole shard number and only non-empty group ids. */
function parseShards(value: string | undefined, key = 'shards'): CiShard[] {
  const parsed: unknown = JSON.parse(value ?? '[]');
  if (!Array.isArray(parsed)) throw new Error(`The plan output \`${key}\` is no list.`);
  return parsed.map((entry: unknown) => {
    if (
      typeof entry !== 'object' ||
      entry === null ||
      !('shard' in entry) ||
      !('groups' in entry) ||
      typeof entry.shard !== 'number' ||
      !Number.isInteger(entry.shard) ||
      entry.shard < 1 ||
      typeof entry.groups !== 'string' ||
      !entry.groups.split(',').every(Boolean)
    )
      throw new Error(`The plan output \`${key}\` holds an entry without a shard number and groups.`);
    return { shard: entry.shard, groups: entry.groups };
  });
}

/** Read the matrix recorded for this run. Before the split, Android wrote one unnumbered result. */
export function jobShards(job: CiJob, plan: RunPlan): CiShard[] | undefined {
  if (job === 'android' && plan.outputs.android_shards !== undefined)
    return parseShards(plan.outputs.android_shards, 'android_shards');
  if (job === 'browser') return plan.shards;
  if (job === 'components') return parseShards(plan.outputs.component_shards, 'component_shards');
  return undefined;
}

/**
 * The specs of each component area that does not run whole; an area without an entry does, and so
 * does every area of a plan without the output.
 */
export function plannedSpecs(outputs: Readonly<Record<string, string>>): Record<string, string[]> {
  const specs = z
    .record(z.string(), z.array(z.string().regex(/^tests\/ui-contracts\/[^,]+\.spec\.ts$/)).min(1))
    .parse(JSON.parse(outputs.component_specs ?? '{}'));
  const selected = groupList(outputs.selected_components);
  const stray = Object.keys(specs).find((area) => !selected.includes(area));
  if (stray) throw new Error(`The plan output \`component_specs\` names ${stray}, which it does not select.`);
  // A spec named under another area would leave that area's own specs out without a word.
  for (const { id, files } of componentAreaGroups([...new Set(Object.values(specs).flat())])) {
    const foreign = specs[id]?.find((spec) => !files.includes(spec));
    if (foreign) throw new Error(`The plan output \`component_specs\` names ${foreign} under ${id}.`);
  }
  return specs;
}

/**
 * The shards of the planner output `key`. Their numbers are unique and they hold each group once:
 * exactly the `selected` groups when the planner lists them.
 */
function checkedShards(
  outputs: Readonly<Record<string, string>>,
  key: string,
  selected?: string[],
): CiShard[] {
  const shards = parseShards(outputs[key], key);
  if (new Set(shards.map((entry) => entry.shard)).size !== shards.length)
    throw new Error(`The plan output \`${key}\` repeats a shard number.`);
  const held = shards.flatMap((entry) => groupList(entry.groups));
  if (
    new Set(held).size !== held.length ||
    (selected && held.toSorted().join() !== selected.toSorted().join())
  )
    throw new Error(`The plan output \`${key}\` does not hold each selected group exactly once.`);
  return shards;
}

/** The planner outputs every plan needs; an empty selection is an empty value, never a missing key. */
const PLANNER_OUTPUTS = [
  'browser',
  'full',
  'full_reason',
  'shards',
  'static',
  'sql',
  'selected_lint',
  'selected_static',
  'selected_unit',
  'selected_sql',
  'selected_components',
  'component_shards',
  'selected_invoices',
  'selected_devices',
  'text_only',
];

/**
 * The planner keys `outputs` lacks. A missing key would read as an empty selection and drop its
 * gates, so Plan refuses such a planner answer, and every later job such a plan.
 */
export const missingPlannerOutputs = (outputs: Readonly<Record<string, string>>): string[] =>
  PLANNER_OUTPUTS.filter((key) => outputs[key] === undefined);

/** The jobs between Plan and Check. */
const WORK_JOBS = CI_JOBS.filter((job) => job !== 'plan' && job !== 'check');

/** A push's plan whose tree `passedTree` passed: no job runs, and every planner key stays, empty. */
function reusedTreePlan(passedTree: string): RunPlan {
  const reason = `The integration run ${passedTree} passed this exact tree.`;
  const empty: Readonly<Record<string, string>> = {
    browser: 'false',
    full: 'false',
    shards: '[]',
    component_shards: '[]',
    text_only: 'false',
  };
  return {
    jobs: ['plan', 'check'],
    skips: Object.fromEntries(WORK_JOBS.map((job) => [job, reason])),
    shards: [],
    outputs: Object.fromEntries(PLANNER_OUTPUTS.map((key) => [key, empty[key] ?? ''])),
  };
}

/** The planner's browser and component shards, after every check that they stand for its selection. */
function plannedShards(outputs: Readonly<Record<string, string>>): {
  browser: CiShard[];
  components: CiShard[];
} {
  const missing = missingPlannerOutputs(outputs);
  if (missing.length) throw new Error(`The planner gave no ${missing.join(', ')}, so nothing is planned.`);
  const browser = checkedShards(outputs, 'shards');
  // A text-only run makes no build and runs no unit suite, so nothing beside it may be selected.
  const beside = [
    'selected_unit',
    'selected_sql',
    'selected_components',
    'selected_invoices',
    'selected_devices',
  ];
  if (outputs.text_only === 'true' && (browser.length > 0 || beside.some((key) => outputs[key])))
    throw new Error('The planner calls the diff text only, but selects groups that only code can break.');
  plannedSpecs(outputs);
  if ((outputs.browser === 'true') !== browser.length > 0)
    throw new Error('The plan output `browser` contradicts its `shards`.');
  return {
    browser,
    components: checkedShards(outputs, 'component_shards', groupList(outputs.selected_components)),
  };
}

/** Why Lint, Build and the SQL, e-invoice and device jobs skip: the planner selected nothing for them, or the event runs no device. */
function selectionSkips(
  event: CiEvent,
  outputs: Readonly<Record<string, string>>,
): Partial<Record<CiJob, string>> {
  const skips: Partial<Record<CiJob, string>> = {};
  if (outputs.text_only === 'true') {
    skips.lint = 'Only text changed, and no linter reads it (lib/testing/selection/fast-tier.ts).';
    skips.build = 'Only text changed, and no build reads it (lib/testing/selection/fast-tier.ts).';
  }
  if (!groupList(outputs.selected_sql).length)
    skips.sql =
      "The plan selects no SQL group: no change reaches the schema, an assertion, the generated types or the SQL job's scripts (lib/testing/selection/fast-tier.ts).";
  if (!groupList(outputs.selected_invoices).length)
    skips.invoices =
      'The plan selects no e-invoice check: no change reaches the invoice core, the renderer, what they import or the dependencies (lib/testing/selection/e-invoice-selection.ts).';
  if (!CI_DAG.android.events.includes(event))
    skips.android =
      'Android runs once per landing, in the integration run, and nightly on main by mobile.yml (werk-flow/werkflow-planning#697).';
  else if (!plannedGroups('android', outputs).length)
    skips.android =
      'The plan selects no device job: no change reaches the phone app (lib/testing/selection/device-selection.ts).';
  return skips;
}

/**
 * The run's plan. A push to main whose commit the merge queue passed runs no job and cites that run.
 * Otherwise every job of the event runs, except a job whose selection is empty.
 */
export function planRun(input: {
  event: CiEvent;
  /** The planner's `$GITHUB_OUTPUT` keys. */
  outputs: Readonly<Record<string, string>>;
  /** The merge-queue run that passed this commit, for a push to main. */
  passedTree: string | undefined;
}): RunPlan {
  const outputs = input.outputs;
  // Checked before a reused tree too: a planner answer that lacks a key fails Plan either way.
  const planned = plannedShards(outputs);
  if (input.event === 'main' && input.passedTree) return reusedTreePlan(input.passedTree);
  const skips = selectionSkips(input.event, outputs);
  const runsBrowser = CI_DAG.browser.events.includes(input.event);
  const shards = runsBrowser ? planned.browser : [];
  if (!runsBrowser) skips.browser = PR_BROWSER_SKIP;
  else if (!shards.length) skips.browser = 'The plan selects no browser group.';
  const runsComponents = CI_DAG.components.events.includes(input.event);
  const components = runsComponents ? planned.components : [];
  if (!runsComponents)
    skips.components =
      'Component contracts run in the integration run, before merge (owner decision 2026-11-27, werk-flow/werkflow-planning#503).';
  else if (!components.length)
    skips.components =
      'The plan selects no component area: no change reaches a contract, its bundle or a stylesheet (lib/testing/selection/fast-tier.ts).';
  return {
    jobs: CI_JOBS.filter((job) => !skips[job]),
    skips,
    shards,
    outputs: {
      ...outputs,
      browser: shards.length ? 'true' : 'false',
      shards: JSON.stringify(shards),
      component_shards: JSON.stringify(components),
      android_shards: JSON.stringify(skips.android ? [] : ANDROID_SHARDS),
    },
  };
}
