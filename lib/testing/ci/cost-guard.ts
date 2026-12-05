import { z } from 'zod';
import type { IntegrationCostExemption } from '../selection/ci-plan';
import {
  costFailure,
  costSummary,
  requiresCostExplanation,
  type IntegrationCost,
} from '../selection/integration-cost';
import { openCiAlerts, referencedCiAlert } from './ci-alert-reference';
import { ownerAppliedLabel, type GitHubRead } from './list-growth-approval';

const COST_LABEL = 'approved: ci cost';
const pullRequestSchema = z.object({
  body: z.string().nullable(),
  labels: z.array(z.object({ name: z.string() })),
});

type CostGuardInput = {
  cost: IntegrationCost;
  exemption: IntegrationCostExemption | undefined;
  repository: string;
  pull: () => number | undefined;
  read: GitHubRead;
};

function pullRequestReason(
  pr: number,
  repository: string,
  read: GitHubRead,
  alerts: () => ReadonlySet<number>,
): string {
  const answer = read(`repos/${repository}/pulls/${pr}`);
  if (answer === undefined) throw new Error(`The body and labels of #${pr} cannot be read.`);
  const pull = pullRequestSchema.parse(JSON.parse(answer));
  const body = (pull.body ?? '').replace(/<!--[\s\S]*?-->/g, '');
  if (
    /^CI cost:[^\S\r\n]*\S[^\r\n]*$/m.test(body) &&
    pull.labels.some(({ name }) => name === COST_LABEL) &&
    ownerAppliedLabel(repository, pr, COST_LABEL, read)
  )
    return `#${pr} has a CI cost reason and owner approval`;
  const alert = referencedCiAlert(body, repository, alerts);
  if (alert !== undefined) return `#${pr} references open CI alert #${alert}`;
  throw new Error(`#${pr} needs a CI cost: <reason> line and the owner's ${COST_LABEL} label.`);
}

/** Explain this PR's selection, or reject it with the most expensive groups. */
export function verifyIntegrationCost(input: CostGuardInput): string {
  const { cost, exemption, repository, pull, read } = input;
  if (!requiresCostExplanation(cost)) return '';
  const summary = costSummary(cost);
  if (exemption) return `${summary} Explained by the planner: ${JSON.stringify(exemption.reason)}.`;
  try {
    const pr = pull();
    if (pr === undefined) throw new Error('No pull request could be identified.');
    const reason = pullRequestReason(pr, repository, read, () => openCiAlerts(repository, read));
    return `${summary} Explained: ${reason}.`;
  } catch (error) {
    throw new Error(costFailure(cost, error instanceof Error ? error.message : String(error)));
  }
}
