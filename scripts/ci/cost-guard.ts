import { spawnSync } from 'node:child_process';
import { verifyIntegrationCost } from '../../lib/testing/ci/cost-guard';
import {
  readCommitBinding,
  readQueueBindings,
  readQueueRange,
  type GitHubRead,
} from '../../lib/testing/ci/list-growth-approval';
import { pullRequestsOf } from '../../lib/testing/ci/measurement';
import type { IntegrationCostExemption } from '../../lib/testing/selection/ci-plan';
import { requiresCostExplanation, type IntegrationCost } from '../../lib/testing/selection/integration-cost';

type SelectionCost = { cost: IntegrationCost; exemption: IntegrationCostExemption | undefined };
type QueueInput = {
  base: string;
  named: readonly number[];
  githubActions: boolean;
  repository: string;
  git: (...args: string[]) => string | undefined;
  read: GitHubRead;
  select: (range: { base: string; head: string }) => SelectionCost;
};

/** Measure each squash against its parent in the queue, the merge base of that contribution. */
export function queueCostNotices(input: QueueInput): string[] {
  const { base, named, repository, git, read, select } = input;
  // The hosted event's base can already include earlier queued squashes.
  const mergeBase = git('merge-base', input.githubActions ? 'origin/main' : base, 'HEAD');
  if (!mergeBase) throw new Error('The merge queue base cannot be read.');
  const range = readQueueRange(mergeBase, git);
  if ('unreadable' in range) throw new Error(range.unreadable);
  if (!range.length || (!input.githubActions && named.length !== range.length))
    throw new Error("The queue commits do not match the run's pull requests.");
  const selections = range.map(select);
  if (!selections.some(({ cost }) => requiresCostExplanation(cost))) return [];
  const numbers = input.githubActions ? githubQueueNumbers(input, range) : [...named].reverse();
  return selections.flatMap((selection, index) => {
    const pr = numbers[index];
    const notice = verifyIntegrationCost({ ...selection, repository, read, pull: () => pr });
    return notice ? [`#${pr}: ${notice}`] : [];
  });
}

function githubQueueNumbers(input: QueueInput, range: readonly { head: string }[]): number[] {
  const { repository, read, named } = input;
  const queue = readQueueBindings(repository, read);
  if ('unreadable' in queue) throw new Error(queue.unreadable);
  const numbers = range.map(({ head }) => {
    const binding = readCommitBinding(repository, head, queue, read);
    if (!binding) throw new Error(`No pull request binds queue commit ${head}.`);
    if ('unreadable' in binding) throw new Error(binding.unreadable);
    return binding.pr;
  });
  if (named.length !== 1 || named[0] !== numbers[0] || new Set(numbers).size !== numbers.length)
    throw new Error('The queue commits do not match the entry named by this run.');
  return numbers;
}

type NoticeInput = SelectionCost & {
  base: string;
  checkout: string;
  environment: NodeJS.ProcessEnv;
  select: QueueInput['select'];
};

export function costNotices(input: NoticeInput): string[] {
  const { environment, checkout, base, select, cost, exemption } = input;
  if (environment.CI_EVENT !== 'pr' && environment.CI_EVENT !== 'integration') return [];
  const repository = environment.GITHUB_REPOSITORY ?? 'werk-flow/werkflow-app';
  const git = (...args: string[]): string | undefined => command('git', args, checkout)?.trim();
  const read: GitHubRead = (...args) => command('gh', ['api', ...args], checkout);
  const named = pullRequestsOf(environment.CI_PRS);
  if ('unreadable' in named) throw new Error(named.unreadable);
  if (environment.CI_EVENT === 'integration')
    return queueCostNotices({
      base,
      named,
      repository,
      git,
      read,
      select,
      githubActions: environment.GITHUB_ACTIONS === 'true',
    });
  const notice = verifyIntegrationCost({
    cost,
    exemption,
    repository,
    read,
    pull: () => (named.length === 1 ? named[0] : undefined),
  });
  return notice ? [notice] : [];
}

function command(program: string, args: string[], cwd: string): string | undefined {
  const answer = spawnSync(program, args, { cwd, encoding: 'utf8' });
  return answer.status === 0 ? answer.stdout : undefined;
}
