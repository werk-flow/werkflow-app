import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ANDROID_STEP } from '../lib/testing/ci/dag';
import { declaredComponentTests } from '../lib/testing/selection/group-durations';
import { narrowComponents } from '../lib/testing/selection/component-specs';
import { componentShards, planLog, plannerOutputs } from '../lib/testing/selection/ci-plan';
import { E_INVOICE_STEP } from '../lib/testing/selection/e-invoice-selection';
import { affectedComponentSpecs } from './ci/component-specs';
import { prepareSelection } from './ci/selection';

// The `Plan` job of .github/workflows/ci.yml: which browser groups this run
// executes and how they split into shards (lib/testing/selection/ci-plan.ts).
// Usage: bun scripts/ci-plan.ts --base <commit> | --full "<reason>" [--component-specs]
// --component-specs builds the component contracts before and after the change and narrows the
// selected areas to the specs it can affect (lib/testing/selection/component-specs.ts).
// --base is a pull request's base or, for a push to main, the previous main
// commit. A base git cannot read (a force push, a new branch) plans a full run.
// It writes `browser`, `shards`, `full`, `full_reason`, `tooling_reason` (a tooling change that
// runs a sample, owner decision D3) to $GITHUB_OUTPUT when set, and the fast tier's selection
// (lib/testing/selection/fast-tier.ts): `selected_components`, `component_shards`,
// `component_specs` (the specs of each area that does not run whole, as JSON),
// `selected_unit`, `selected_sql`, `selected_static`, `selected_lint` and `text_only`, and `selected_invoices`
// (lib/testing/selection/e-invoice-selection.ts) and `selected_devices`
// (lib/testing/selection/device-selection.ts), each group list comma-separated and empty when
// the run needs none.
// scripts/ci/job.ts plan runs it and decides which jobs the run executes.
const repository = resolve(import.meta.dir, '..');
const [flag, value, narrow] = process.argv.slice(2);
if ((flag !== '--base' && flag !== '--full') || !value || (narrow && narrow !== '--component-specs'))
  throw new Error('Usage: bun scripts/ci-plan.ts --base <commit> | --full "<reason>" [--component-specs]');

const selection = await prepareSelection(repository);
const selected = selection(
  flag === '--base' ? { kind: 'change', base: value, head: 'HEAD' } : { kind: 'full', reason: value },
);
const { groups, plan, fast, invoices, devices, durations } = selected;
const areas = narrow ? await narrowedAreas() : { components: fast.components, specs: {}, durations };
for (const line of planLog(plan, fast.reasons, invoices, devices)) console.info(line);
const output = process.env.GITHUB_OUTPUT;
if (output)
  appendFileSync(
    output,
    `${Object.entries(
      plannerOutputs({
        groups,
        plan,
        fast: { ...fast, components: areas.components },
        selectedInvoices: invoices ? E_INVOICE_STEP : '',
        selectedDevices: devices ? ANDROID_STEP : '',
        componentShards: componentShards(areas.components, areas.durations),
        componentSpecs: areas.specs,
      }),
    )
      .map(([key, value]) => `${key}=${value}`)
      .join('\n')}\n`,
  );

/** The selected component areas with the specs the change can affect; every area whole when that is unknown. */
async function narrowedAreas(): Promise<ReturnType<typeof narrowComponents>> {
  const whole = { components: fast.components, specs: {}, durations };
  if (!fast.components.length) return whole;
  const reason = selected.wholeAreas;
  const affected =
    reason === undefined && selected.mergeBase
      ? await affectedComponentSpecs(repository, selected.mergeBase)
      : undefined;
  if (!affected) {
    console.info(`[ci-plan] Component areas run whole: ${JSON.stringify(reason ?? 'no comparison')}.`);
    return whole;
  }
  const narrowed = narrowComponents({
    components: fast.components,
    groups,
    affected: new Set(affected.keys()),
    durations,
    testsIn: (specs) =>
      declaredComponentTests(repository, [{ id: 'specs', kind: 'ui', files: specs }]).specs ?? 0,
  });
  console.info(`[ci-plan] The change can affect ${affected.size} component specs.`);
  for (const [cause, specs] of Map.groupBy(affected.keys(), (spec) => affected.get(spec) ?? ''))
    console.info(`  ${JSON.stringify(cause)} | ${JSON.stringify(specs.join())}`);
  return narrowed;
}
