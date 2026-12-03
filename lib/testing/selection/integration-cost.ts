import type { CiPlan } from './ci-plan';
import limit from './ci-cost-limit.json';
import type { FastTierPlan } from './fast-tier';
import { groupSecondsOf, type GroupDurations } from './group-durations';

type CostGroup = { id: string; reason: string; seconds: number };
export type IntegrationCost = { seconds: number; topGroups: readonly CostGroup[] };

/** Sum group time across the browser and component shards, before any reuse. */
export function integrationCost(
  plan: Pick<CiPlan, 'browser'>,
  fast: Pick<FastTierPlan, 'components' | 'reasons'>,
  durations: GroupDurations,
): IntegrationCost {
  const secondsOf = groupSecondsOf(durations);
  const groups = [
    ...plan.browser,
    ...fast.components.map((id) => ({ id, reason: fast.reasons[id] ?? 'Selected component area' })),
  ].map((group) => ({ ...group, seconds: secondsOf(group.id) }));
  return {
    seconds: groups.reduce((sum, group) => sum + group.seconds, 0),
    topGroups: groups
      .sort((left, right) => right.seconds - left.seconds || left.id.localeCompare(right.id))
      .slice(0, 5),
  };
}

export const requiresCostExplanation = (cost: IntegrationCost): boolean => cost.seconds > limit.seconds;

const minutes = (seconds: number): string => (seconds / 60).toFixed(2);

export function costSummary(cost: IntegrationCost): string {
  return `Planned integration cost ${minutes(cost.seconds)} job-minutes (limit ${minutes(limit.seconds)}).`;
}

export function costFailure(cost: IntegrationCost, detail: string): string {
  return [
    `${costSummary(cost)} ${detail}`,
    'Largest selected groups:',
    ...cost.topGroups.map(
      ({ id, seconds, reason }) =>
        `  ${JSON.stringify(id)}: ${minutes(seconds)} min, ${JSON.stringify(reason)}`,
    ),
  ].join('\n');
}
