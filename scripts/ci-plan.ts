import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ciBrowserHoldUntil, midnightProofHoldUntil } from '../lib/testing/runner/group-schedule';
import { DEVICE_STEPS } from '../lib/testing/ci/dag';
import { componentShards, planLog, plannerOutputs } from '../lib/testing/selection/ci-plan';
import { integrationCost } from '../lib/testing/selection/integration-cost';
import { E_INVOICE_STEP } from '../lib/testing/selection/e-invoice-selection';
import { costNotices } from './ci/cost-guard';
import { prepareSelection } from './ci/selection';

// The `Plan` job of .github/workflows/ci.yml: which browser groups this run
// executes and how they split into shards (lib/testing/selection/ci-plan.ts).
// Usage: bun scripts/ci-plan.ts --base <commit> | --full "<reason>"
// --base is a pull request's base or, for a push to main, the previous main
// commit. A base git cannot read (a force push, a new branch) plans a full run.
// It writes `browser`, `shards`, `full`, `full_reason`, `tooling_reason` (a tooling change that
// runs a sample, owner decision D3) and `midnight_until` to $GITHUB_OUTPUT when set, and the fast
// tier's selection (lib/testing/selection/fast-tier.ts): `selected_components`, `component_shards`,
// `selected_unit`, `selected_sql`, `selected_static`, `selected_lint` and `text_only`, and `selected_invoices`
// (lib/testing/selection/e-invoice-selection.ts) and `selected_devices`
// (lib/testing/selection/device-selection.ts), each group list comma-separated and empty when
// the run needs none.
// scripts/ci/job.ts plan runs it and decides which jobs the run executes; with CI_EVENT=pr it
// sets no midnight hold.
const repository = resolve(import.meta.dir, '..');
const [flag, value] = process.argv.slice(2);
if ((flag !== '--base' && flag !== '--full') || !value)
  throw new Error('Usage: bun scripts/ci-plan.ts --base <commit> | --full "<reason>"');

const selection = await prepareSelection(repository);
const { groups, plan, fast, invoices, devices, durations } = selection(
  flag === '--base' ? { kind: 'change', base: value, head: 'HEAD' } : { kind: 'full', reason: value },
);
for (const line of planLog(plan, fast.reasons, invoices, devices)) console.info(line);
const now = new Date();
const proofMinutes = process.env.MIDNIGHT_PROOF_MINUTES;
const holdUntil = proofMinutes
  ? midnightProofHoldUntil({ now, minutes: proofMinutes, ref: process.env.GITHUB_REF_NAME ?? '' })
  : ciBrowserHoldUntil(now);
// A pull request's run starts no browser shard (scripts/ci/job.ts plan), so it never waits.
// scripts/ci/job.ts plan announces the wait from its final plan, after reuse.
const midnightUntil =
  process.env.CI_EVENT !== 'pr' && plan.shards.length && holdUntil ? holdUntil.toISOString() : '';
const output = process.env.GITHUB_OUTPUT;
function writeOutputs(values: Record<string, string>): void {
  if (output)
    appendFileSync(
      output,
      `${Object.entries(values)
        .map(([key, value]) => `${key}=${value}`)
        .join('\n')}\n`,
    );
}

try {
  const notices =
    flag === '--base'
      ? costNotices({
          cost: integrationCost(plan, fast, durations),
          base: value,
          checkout: repository,
          environment: process.env,
          exemption: plan.costExemption,
          select: (range) => {
            const selected = selection({ kind: 'change', ...range });
            return {
              cost: integrationCost(selected.plan, selected.fast, selected.durations),
              exemption: selected.plan.costExemption,
            };
          },
        })
      : [];
  writeOutputs({
    ...plannerOutputs({
      groups,
      plan,
      fast,
      selectedInvoices: invoices ? E_INVOICE_STEP : '',
      selectedDevices: devices ? Object.values(DEVICE_STEPS).join() : '',
      midnightUntil,
      componentShards: componentShards(fast.components, durations),
    }),
    ...(notices.length ? { ci_cost_notice: JSON.stringify(notices) } : {}),
  });
} catch (error) {
  const denial = error instanceof Error ? error.message : String(error);
  if (!output) throw error;
  writeOutputs({ ci_cost_denial: JSON.stringify(denial) });
}
