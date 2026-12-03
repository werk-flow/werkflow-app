import { z } from 'zod';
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
  fullReason: string | undefined;
  repository: string;
  pulls: () => readonly number[];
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

/** An expensive plan needs one explanation for the full selection or one for each PR in its batch. */
export function verifyIntegrationCost(input: CostGuardInput): string {
  const { cost, fullReason, repository, pulls, read } = input;
  if (!requiresCostExplanation(cost)) return '';
  const summary = costSummary(cost);
  if (fullReason) return `${summary} Explained by the planner: ${JSON.stringify(fullReason)}.`;
  try {
    const numbers = pulls();
    if (!numbers.length) throw new Error('No pull request could be identified.');
    let open: ReadonlySet<number> | undefined;
    const alerts = (): ReadonlySet<number> => (open ??= openCiAlerts(repository, read));
    const reasons = numbers.map((pr) => pullRequestReason(pr, repository, read, alerts));
    return `${summary} Explained: ${reasons.join(', ')}.`;
  } catch (error) {
    throw new Error(costFailure(cost, error instanceof Error ? error.message : String(error)));
  }
}
